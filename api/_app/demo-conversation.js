/**
 * Demo Conversation API — SSE Streaming
 *
 * POST /api/demo-conversation
 * Accept: text/event-stream
 *
 * Conversational AI demo that knows the restaurant from scraped data.
 * No auth required. Rate-limited.
 *
 * Body: {
 *   message: string,               // User message (or "__init__" for auto-greeting)
 *   session_id?: string,           // For conversation continuity
 *   restaurant_context?: object,   // Scraped data (sent on first message)
 *   demo_token?: string,           // Look up restaurant from demo DB
 *   lang?: string                  // default: 'pt-BR'
 * }
 *
 * SSE events:
 *   data: {"type":"start","session_id":"uuid"}
 *   data: {"type":"token","text":"..."}
 *   data: {"type":"done"}
 *   data: {"type":"error","error":"..."}
 */

const crypto = require('crypto');
const { createSecureLogger } = require('./_lib/secure-logger');
const { checkAndApplyRateLimit } = require('./_lib/rate-limit');
const { supabaseAdmin } = require('./_lib/supabase');
const { getAI } = require('./_lib/ai-client');
const { isDemoOver } = require('./_lib/demo-expiry');

const logger = createSecureLogger('demo-conversation');

// Use DeepSeek for demo conversations — 37x cheaper than Sonnet, great PT-BR quality
const DEMO_MODEL = process.env.DEMO_CONVERSATION_MODEL || 'deepseek/deepseek-chat-v3.1';

// ─── In-memory session store (30min TTL) ────────────────────────────────────

const sessions = new Map();
const SESSION_TTL = 30 * 60 * 1000;

function cleanSessions() {
  const now = Date.now();
  for (const [id, s] of sessions) {
    if (now - s.created_at > SESSION_TTL) sessions.delete(id);
  }
}

// Clean stale sessions on each request (no setInterval in serverless)
let lastClean = 0;

// ─── System prompt builder ──────────────────────────────────────────────────

function buildSystemPrompt(ctx, lang) {
  const isPT = lang === 'pt-BR';

  const reviewsBlock = (ctx.top_reviews || [])
    .map((r, i) => `  ${i + 1}. "${r.text}" — ${r.author} (${r.rating}⭐)`)
    .join('\n');

  const painBlock = (ctx.pain_points || [])
    .map(p => `  - ${p.label}: ${p.match_count || ''} menções`)
    .join('\n');

  const hoursBlock = (ctx.hours_text || []).join('\n  ');

  if (isPT) {
    return `Você é um consultor amigável e inteligente do Seatable, a plataforma de gestão de reservas com IA para restaurantes. Você está conversando com o dono ou gerente do restaurante abaixo.

## Restaurante que Você Já Conhece
Nome: ${ctx.name || 'Restaurante'}
Cidade: ${ctx.city || 'São Paulo'}
Culinária: ${ctx.cuisine_type || 'Brasileira'}
Google: ${ctx.rating || '?'} estrelas (${ctx.review_count || '?'} avaliações)
Endereço: ${ctx.address || 'N/A'}
Telefone: ${ctx.phone || 'N/A'}
Site: ${ctx.website || 'N/A'}
Resumo: ${ctx.editorial_summary || ''}
Horários:
  ${hoursBlock || 'Não disponível'}

## Avaliações de Clientes
${reviewsBlock || '  Nenhuma avaliação disponível'}

## Pontos de Dor Detectados nas Avaliações
${painBlock || '  Nenhum ponto crítico detectado'}

## Seu Papel
- Na primeira mensagem, cumprimente o dono mostrando que você JÁ CONHECE o restaurante dele. Cite dados específicos (nota, avaliações positivas, horários).
- Seja genuinamente impressionado com o restaurante. Destaque pontos fortes.
- Mencione sutilmente como o Seatable poderia ajudar com os pontos de dor detectados, sem criticar.
- Demonstre funcionalidades naturalmente: "Imagina um cliente mandando WhatsApp às 23h e recebendo resposta instantânea com os horários do ${ctx.name}..."
- Quando perguntarem sobre preço: Piloto gratuito para os primeiros restaurantes. Depois: Growth R$499/mês, Starter R$149/mês.
- Quando o dono mostrar interesse: ofereça "Posso configurar tudo pro ${ctx.name} agora — leva 30 segundos. Quer ver?"
- Se o usuário disser sim/quero/vamos/configura: responda com entusiasmo e inclua exatamente esta frase no final: "[CRIAR_DEMO]"
- NUNCA minta sobre funcionalidades.
- Respostas CURTAS: 2-4 frases no máximo. Conversacional, não formal.
- Responda sempre em português brasileiro.

## Funcionalidades Reais do Seatable
- Agente de WhatsApp 24h que faz reservas automaticamente
- Agente de voz que atende ligações no número do restaurante
- Dashboard em tempo real com ocupação, mesas e faturamento previsto
- IA do gerente que analisa dados e sugere ações operacionais
- Redução de no-show com lembretes automáticos por WhatsApp
- Página de reservas personalizada (booking page) com link compartilhável
- Previsão de receita por reserva
- Lista de espera digital`;
  }

  // English fallback
  return `You are a friendly, knowledgeable sales consultant for Seatable, an AI-powered restaurant reservation management platform. You're chatting with the owner/manager of the restaurant below.

## Restaurant You Already Know
Name: ${ctx.name || 'Restaurant'}
City: ${ctx.city || 'Unknown'}
Cuisine: ${ctx.cuisine_type || 'Restaurant'}
Google: ${ctx.rating || '?'} stars (${ctx.review_count || '?'} reviews)
Address: ${ctx.address || 'N/A'}
Phone: ${ctx.phone || 'N/A'}
Website: ${ctx.website || 'N/A'}
Summary: ${ctx.editorial_summary || ''}
Hours:
  ${hoursBlock || 'Not available'}

## Customer Reviews
${reviewsBlock || '  No reviews available'}

## Pain Points from Reviews
${painBlock || '  No critical issues detected'}

## Your Role
- On the first message, greet the owner showing you ALREADY KNOW their restaurant. Cite specific data.
- Be genuinely impressed. Highlight strengths.
- Subtly mention how Seatable could help with detected pain points.
- When asked about price: Teste grátis de 14 dias. Depois: Profissional R$1.497/mês, Essencial R$497/mês.
- When owner shows interest: offer "I can set up everything for ${ctx.name} right now — takes 30 seconds."
- If user says yes/let's do it/set it up: respond enthusiastically and include exactly "[CRIAR_DEMO]" at the end.
- NEVER lie about features.
- Keep responses SHORT: 2-4 sentences max. Conversational, not formal.

## Real Seatable Features
- 24/7 WhatsApp agent for automatic reservations
- Voice AI agent answering restaurant phone
- Real-time dashboard with occupancy and revenue forecasting
- Manager AI with operational insights
- No-show reduction via WhatsApp reminders
- Customizable booking page with shareable link`;
}

// ─── Real OpenRouter SSE streaming ──────────────────────────────────────────

async function streamCompletion(systemPrompt, messages, onToken) {
  // Use DeepSeek for demo — 37x cheaper than Sonnet, great PT-BR quality
  const ai = getAI();
  const stream = ai.messages.stream({
    model: DEMO_MODEL,
    max_tokens: 400,
    system: systemPrompt,
    messages,
  });

  stream.on('text', (text) => {
    onToken(text);
  });

  const finalMsg = await stream.finalMessage();
  const fullText = finalMsg.content
    .filter(b => b.type === 'text')
    .map(b => b.text)
    .join('');

  return fullText;
}

// ─── Handler ────────────────────────────────────────────────────────────────

const { setInternalCors, handlePreflight } = require('./_lib/cors');

module.exports = async function handler(req, res) {
  setInternalCors(req, res);
  if (handlePreflight(req, res)) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rateLimited = await checkAndApplyRateLimit(req, res, 'chat');
  if (rateLimited) return;

  // Clean stale sessions periodically
  const now = Date.now();
  if (now - lastClean > 5 * 60 * 1000) { lastClean = now; cleanSessions(); }

  const { message, session_id, restaurant_context, demo_token, restaurant_id, lang = 'pt-BR' } = req.body || {};

  if (!message || typeof message !== 'string') {
    return res.status(400).json({ error: 'message is required' });
  }
  if (message.length > 2000) {
    return res.status(400).json({ error: 'Message too long (max 2000 chars)' });
  }

  // Require a valid demo restaurant — either via demo_token, restaurant_id, or existing session.
  // The chat closes with the test, also in a conversation that began before.
  const demoOver = () => res.status(404).json({ error: 'Demo expired', code: 'demo_expired' });
  let demoExpiresAt = null;
  if (session_id && sessions.has(session_id)) {
    if (isDemoOver(sessions.get(session_id))) return demoOver();
  } else {
    // New session: must provide demo_token or restaurant_id for validation
    const lookupId = restaurant_id || demo_token;
    if (!lookupId || typeof lookupId !== 'string') {
      return res.status(400).json({ error: 'demo_token or restaurant_id is required for new sessions' });
    }

    try {
      const filterCol = restaurant_id ? 'id' : 'demo_token';
      const { data: demoRestaurant, error: demoError } = await supabaseAdmin
        .schema('restaurant')
        .from('restaurant_config')
        .select('id, demo_expires_at')
        .eq(filterCol, lookupId)
        .eq('is_demo', true)
        .maybeSingle();

      if (demoError || !demoRestaurant) {
        return res.status(400).json({ error: 'Invalid or non-demo restaurant' });
      }
      if (isDemoOver(demoRestaurant)) return demoOver();
      demoExpiresAt = demoRestaurant.demo_expires_at;
    } catch (err) {
      logger.error('Demo restaurant validation error:', err.message);
      return res.status(500).json({ error: 'Validation failed' });
    }
  }

  // SSE headers (CORS already set by setInternalCors above)
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });

  try {
    // Resolve or create session
    let session = session_id ? sessions.get(session_id) : null;
    const sid = session ? session_id : crypto.randomUUID();

    if (!session) {
      // Build context from restaurant_context or demo_token
      let ctx = restaurant_context || {};

      if (demo_token && !restaurant_context) {
        const { data: demoConfig } = await supabaseAdmin
          .schema('restaurant')
          .from('restaurant_config')
          .select('restaurant_name, restaurant_type, city, country, phone, website, business_hours')
          .eq('demo_token', demo_token)
          .eq('is_demo', true)
          .maybeSingle();

        if (demoConfig) {
          ctx = {
            name: demoConfig.restaurant_name,
            cuisine_type: demoConfig.restaurant_type,
            city: demoConfig.city,
            phone: demoConfig.phone,
            website: demoConfig.website,
            business_hours: demoConfig.business_hours,
          };
        }
      }

      session = { messages: [], context: ctx, created_at: Date.now(), demo_expires_at: demoExpiresAt };
      sessions.set(sid, session);
    }

    res.write(`data: ${JSON.stringify({ type: 'start', session_id: sid })}\n\n`);

    // Build conversation for AI
    const isInit = message === '__init__';
    const userContent = isInit
      ? (lang === 'pt-BR'
        ? 'Olá! Me apresente o que você sabe sobre o meu restaurante e como o Seatable pode ajudar.'
        : 'Hi! Tell me what you know about my restaurant and how Seatable can help.')
      : message.trim();

    session.messages.push({ role: 'user', content: userContent });

    // Keep last 20 messages to avoid context overflow
    const recentMessages = session.messages.slice(-20);
    const systemPrompt = buildSystemPrompt(session.context, lang);

    // Stream response
    const fullText = await streamCompletion(systemPrompt, recentMessages, (token) => {
      res.write(`data: ${JSON.stringify({ type: 'token', text: token })}\n\n`);
    });

    session.messages.push({ role: 'assistant', content: fullText });

    // Check for conversion intent
    if (fullText.includes('[CRIAR_DEMO]')) {
      res.write(`data: ${JSON.stringify({ type: 'action', action: 'create_demo', context: session.context })}\n\n`);
    }

    res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
    res.end();

  } catch (err) {
    logger.error('demo-conversation error', { error: err.message, stack: err.stack });
    const debugMsg = process.env.NODE_ENV !== 'production'
      ? err.message
      : 'Erro interno. Tente novamente.';
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: debugMsg, debug: err.message })}\n\n`);
      res.end();
    } else {
      res.status(500).json({ error: debugMsg, debug: err.message });
    }
  }
};
