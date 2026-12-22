'use strict';

/**
 * A FIAÇÃO das duas travas do diagnóstico de 27/09/2026:
 *  1. Pergunta sobre o produto ou "já resolvido" → o turno É a prévia, mesmo
 *     quando o modelo só responde texto (36 respostas, 0 prévias em 30 dias).
 *  2. Toda resposta passa pelo portão de claims: "a gorjeta vai direto pro
 *     garçom" não sai, e a linha do tempo mostra por quê.
 */

const AGORA_COMERCIAL_MS = Date.UTC(2026, 7, 25, 17, 0, 0); // terça 14:00 SP

const LEAD = { id: 'L1', name: 'Bar Teste', whatsapp_phone: '+5511981890082', prospect_state: 'conversando', conversa_fatos: {} };

function montar({ acao, inbound, previaJaEnviada = false }) {
  jest.resetModules();
  const enviados = [];
  const eventos = [];
  const patches = [];
  const chamadas = [];

  jest.doMock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) }));
  jest.doMock('../_lib/whatsapp-sender', () => ({
    sendWhatsAppMessage: async (to, texto) => { enviados.push(texto); return { success: true, messageId: 'wamid.X' }; },
  }));
  jest.doMock('../_lib/rate-limit', () => ({ acquireProcessingLock: async () => true, releaseProcessingLock: async () => {} }));
  jest.doMock('../_lib/prospecting/prospect-dry-run', () => ({ isDryRun: () => false }));
  jest.doMock('../_lib/prospecting/routing', () => ({ getProspectingPhoneNumberId: () => '123' }));
  jest.doMock('../_lib/prospecting/prospect-agent', () => ({
    generateReply: async (args) => { chamadas.push(args); return acao; },
    FOUNDER_WHATSAPP: '+5511999990000',
    isFounderNumber: () => false,
    COMPANION_TEXT: jest.requireActual('../_lib/prospecting/prospect-agent').COMPANION_TEXT,
  }));
  jest.doMock('../_lib/prospecting/prospect-demo', () => ({
    criarPreviaDemo: async () => ({ ok: true, url: 'https://useracha.app/previa/abc' }),
    previaLinkInHistory: () => (previaJaEnviada ? 'https://useracha.app/previa/old' : null),
  }));
  jest.doMock('../_lib/prospecting/prospect-store', () => ({
    loadHistory: async () => [{ direcao: 'in', corpo: inbound, enviada_em: new Date(AGORA_COMERCIAL_MS - 60000).toISOString() }],
    patchLead: async (id, p) => { patches.push(p); return { ok: true }; },
    recordEvent: async (id, txt) => { eventos.push(txt); },
    storeMessage: async () => ({}),
    isOptedOut: async () => false,
    recordOptout: async () => ({ ok: true }),
    inboundFingerprint: () => 'fp',
    claimInbound: async () => true,
    releaseInbound: async () => {},
    updateIntent: async () => {},
    findLeadByPhone: async () => null,
  }));

  const { respondToProspect } = require('../_lib/prospecting/prospect-responder');
  const rodar = () => respondToProspect({ lead: { ...LEAD }, from: '5511981890082', text: inbound, nowMs: AGORA_COMERCIAL_MS });
  return { rodar, enviados, eventos, patches, chamadas };
}

describe('prévia por garantia', () => {
  test('"o q é racha?" + modelo só responde texto → sai a prévia com link', async () => {
    const t = montar({
      inbound: 'o q é esse racha?',
      acao: { tipo: 'responder', texto: 'é pagar a conta pelo QR, cada um a sua parte. como vocês fecham a conta hoje?' },
    });
    await t.rodar();
    const tudo = t.enviados.join('\n');
    expect(tudo).toContain('https://useracha.app/previa/abc');
    expect(tudo).toContain('é pagar a conta pelo QR');
    expect(tudo).not.toMatch(/como vocês fecham a conta hoje\?/); // a sondagem sai
    expect(t.eventos.join(' ')).toMatch(/prévia enviada/);
    expect(String(t.chamadas[0].injectUserTurn)).toMatch(/criar_demo/);
  });

  test('"a gente já divide na maquininha" → prévia uma vez', async () => {
    const t = montar({
      inbound: 'a gente já divide a conta na maquininha, funciona bem',
      acao: { tipo: 'responder', texto: 'faz sentido.' },
    });
    await t.rodar();
    expect(t.enviados.join('\n')).toContain('https://useracha.app/previa/abc');
    // Tentativa única: parqueado mesmo sem o detector de recusa disparar.
    expect(t.patches.some((p) => p.prospect_state === 'recusou')).toBe(true);
  });

  test('prévia já enviada → nada é forçado (não repete o link)', async () => {
    const t = montar({
      inbound: 'como funciona?',
      acao: { tipo: 'responder', texto: 'é pelo QR da mesa' },
      previaJaEnviada: true,
    });
    await t.rodar();
    expect(t.enviados.join('\n')).not.toContain('previa/abc');
    expect(t.chamadas[0].injectUserTurn || null).toBeNull();
  });

  test('conversa comum não é forçada', async () => {
    const t = montar({ inbound: 'bom dia', acao: { tipo: 'responder', texto: 'bom dia!' } });
    await t.rodar();
    expect(t.enviados).toEqual(['bom dia!']);
  });
});

describe('portão de claims no envio', () => {
  test('"a gorjeta vai direto pro garçom" NÃO sai, e o bloqueio fica registrado', async () => {
    const t = montar({
      inbound: 'bom dia',
      acao: { tipo: 'responder', texto: 'cada um paga a sua parte e a gorjeta vai direto pro garçom' },
    });
    await t.rodar();
    expect(t.enviados).toEqual([]);
    expect(t.eventos.join(' ')).toMatch(/BLOQUEADA.*gorjeta-direta/);
    // Nada saiu: o lead vai pro fundador em vez de seguir como se tivesse saído.
    const p = t.patches.find((x) => x.prospect_state);
    expect(p.prospect_state).toBe('handoff');
    expect(p.handoff_motivo).toMatch(/portão de claims/);
  });

  // Caso Bario medido em 21/12/2026: o haiku-4.5 escala 20 em 20, mas escreve
  // "vou encaminhar tudo pro e-mail de compras" e o portão barra. Antes o lead
  // ficava sem resposta e o motivo do modelo (com o e-mail) era apagado.
  test('escalada barrada: sai o aviso padrão e o motivo do modelo fica', async () => {
    const t = montar({
      inbound: 'manda a proposta pro compras@bario.com.br que eles avaliam',
      acao: {
        tipo: 'handoff',
        motivo: 'lead passou compras@bario.com.br para a proposta',
        texto: 'tranquilo! vou encaminhar tudo pro e-mail de compras e o time avalia com calma.',
      },
    });
    await t.rodar();
    expect(t.enviados.join('\n')).not.toMatch(/encaminhar tudo/);
    expect(t.enviados.join('\n')).toContain('deixa eu confirmar isso direitinho');
    expect(t.eventos.join(' ')).toMatch(/BLOQUEADA.*promessa-de-envio/);
    const p = t.patches.find((x) => x.prospect_state);
    expect(p.prospect_state).toBe('handoff');
    expect(p.handoff_motivo).toContain('compras@bario.com.br');
    expect(p.handoff_motivo).toMatch(/portão de claims/);
  });

  test('escalada com resposta limpa segue igual', async () => {
    const t = montar({
      inbound: 'manda a proposta pro compras@bario.com.br',
      acao: { tipo: 'handoff', motivo: 'lead passou compras@bario.com.br', texto: 'obrigada! quem cuida disso vai entrar em contato por aí.' },
    });
    await t.rodar();
    expect(t.enviados).toEqual(['obrigada! quem cuida disso vai entrar em contato por aí.']);
    expect(t.patches.find((x) => 'handoff_motivo' in x).handoff_motivo).toBe('lead passou compras@bario.com.br');
  });

  test('prévia barrada NÃO registra "prévia enviada"', async () => {
    const t = montar({
      inbound: 'o q é esse racha?',
      acao: { tipo: 'responder', texto: 'cada um paga a sua parte e a gorjeta vai direto pro garçom.' },
    });
    await t.rodar();
    expect(t.enviados).toEqual([]);
    expect(t.eventos.join(' ')).not.toMatch(/prévia enviada/);
    expect(t.patches.find((x) => x.prospect_state).prospect_state).toBe('handoff');
  });
});
