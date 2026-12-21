/**
 * E2E do funil "Demo em Conversa" em PRODUÇÃO (seatable.one), num Chromium
 * real (rAF vivo → AnimatePresence funciona, diferente do pane headless).
 *
 * Percurso: hero → /demo/setup → busca → confirmação explícita → criação sem
 * e-mail → overlay ConversaPrimeiro → reserva via chat (chip + nome) →
 * PAYOFF ("Reserva confirmada" → "Ver no painel") → painel com card de
 * payoff + captura pós-aha → captura por e-mail (attach-contact) → a reserva
 * do chat foi GRAVADA (web-chat), aparece na lista com a etiqueta "teste" e o
 * reenvio do mesmo pedido não cria outra linha. 15 passos.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'fs';

const SHOTS = new URL('./shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const RESTAURANTE = process.env.PW_RESTAURANTE || 'Bráz Pizzaria';
const CIDADE = process.env.PW_CIDADE || 'São Paulo';
const EMAIL = process.env.PW_EMAIL || 'stefanogebara+demotest@gmail.com';

const passos = [];
function ok(nome) { passos.push(`✓ ${nome}`); console.log(`✓ ${nome}`); }

const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || undefined });
const ctx = await browser.newContext({
  locale: 'pt-BR',
  viewport: { width: 1400, height: 900 },
});
const page = await ctx.newPage();
page.setDefaultTimeout(30_000);

// Sentinela de datas: toda resposta do chat da recepcionista com booking
// precisa cair numa janela sã (hoje..+30d). Pega regressões tipo "sexta =
// 31/01/2025". O chat de um demo com token fala com /api/demo/web-chat, que
// GRAVA a reserva: a resposta traz { reply, booking: null | { reservation_id,
// date, time, party_size, customer_name }, test_mode_notice }.
const WEB_CHAT = '/api/demo/web-chat';
const bookings = [];
const respostasChat = []; // { url, body, json } de cada POST ao web-chat
page.on('response', async (r) => {
  if (!r.url().includes(WEB_CHAT) || r.request().method() !== 'POST') return;
  try {
    const j = await r.json();
    respostasChat.push({ url: r.url(), body: r.request().postData(), json: j });
    if (j && j.booking) bookings.push(j.booking);
  } catch {}
});
function validarBookings() {
  for (const b of bookings) {
    const d = new Date(b.date + 'T12:00:00Z');
    const dias = (d - Date.now()) / 86400000;
    if (!(dias >= -1 && dias <= 30)) throw new Error('DATA INSANA no booking: ' + JSON.stringify(b));
  }
  if (!bookings.length) throw new Error('nenhum booking capturado na rede');
  return bookings[bookings.length - 1];
}

// A resposta do web-chat que trouxe a reserva: tem reservation_id (a reserva
// foi gravada) e a data que o visitante pediu ("sexta": uma sexta dentro de
// hoje..+7 dias). `partySize` e `horaPrefixo` conferem o que o roteiro pediu.
function validarReservaSalva(b, { partySize, horaPrefixo, nome }) {
  if (!b.reservation_id) throw new Error('booking sem reservation_id (nada foi gravado): ' + JSON.stringify(b));
  const d = new Date(b.date + 'T12:00:00Z');
  const dias = (d - Date.now()) / 86400000;
  if (d.getUTCDay() !== 5 || !(dias >= -1 && dias <= 8)) {
    throw new Error('a data do booking não é a sexta pedida (hoje..+7d): ' + b.date);
  }
  if (b.party_size !== partySize) throw new Error(`party_size ${b.party_size}, pedido ${partySize}`);
  if (horaPrefixo && !String(b.time).startsWith(horaPrefixo)) throw new Error(`hora ${b.time}, pedida ${horaPrefixo}`);
  if (!String(b.customer_name || '').toLowerCase().includes(nome.toLowerCase())) {
    throw new Error(`customer_name "${b.customer_name}" não tem "${nome}"`);
  }
}

// Linhas da lista de reservas do painel que carregam uma etiqueta de demo
// ("exemplo" = reserva de exemplo, "teste" = reserva feita no chat). A lista
// mostra um dia por aba, então varre Hoje, Amanhã e Esta Semana. O clique é
// despachado direto no botão: funciona mesmo com algum overlay por cima.
async function linhasComEtiqueta() {
  const achadas = [];
  for (const aba of ['Hoje', 'Amanhã', 'Esta Semana']) {
    const botao = page.locator('button', { hasText: new RegExp('^\\s*' + aba) }).first();
    if (!(await botao.count())) continue;
    await botao.dispatchEvent('click');
    await page.waitForTimeout(400);
    const linhas = await page.locator('[data-testid="reservation-test-chip"]').evaluateAll((els) =>
      els.map((el) => ({
        etiqueta: el.textContent.trim().toLowerCase(),
        texto: (el.closest('div.flex-wrap.border-b') || el.parentElement).innerText,
      })),
    );
    for (const l of linhas) achadas.push({ aba, ...l });
  }
  return achadas;
}
function linhasDaReserva(linhas, b) {
  const hora = String(b.time).slice(0, 5);
  return linhas.filter((l) => l.etiqueta === 'teste'
    && l.texto.includes(b.customer_name) && l.texto.includes(hora));
}
// Espera a lista refazer a busca da sessão depois da reserva.
async function esperarLinhaDaReserva(b) {
  const limite = Date.now() + 25_000;
  let linhas = [];
  while (Date.now() < limite) {
    linhas = await linhasComEtiqueta();
    if (linhasDaReserva(linhas, b).length) return linhas;
    await page.waitForTimeout(1500);
  }
  throw new Error(`a reserva ${b.customer_name} ${String(b.time).slice(0, 5)} não apareceu com a etiqueta "teste" `
    + `(abas Hoje/Amanhã/Esta Semana; etiquetas vistas: ${linhas.map((l) => l.aba + ':' + l.etiqueta).join(', ') || 'nenhuma'})`);
}

// Os três passos novos, depois que o chat reservou: a reserva foi gravada
// (resposta da rede), aparece na lista com "teste" (e a de exemplo com
// "exemplo"), e repetir o MESMO pedido não cria outra linha.
async function conferirReservaGravada(esperado) {
  const comReserva = respostasChat.find((x) => x.json && x.json.booking);
  if (!comReserva) throw new Error('nenhuma resposta do web-chat trouxe booking');
  const b = comReserva.json.booking;
  validarReservaSalva(b, esperado);
  ok(`web-chat gravou a reserva (reservation_id) para a data pedida: ${b.date} ${b.time}`);

  const linhas = await esperarLinhaDaReserva(b);
  if (!linhas.some((l) => l.etiqueta === 'exemplo')) {
    throw new Error('nenhuma linha com a etiqueta "exemplo" na lista do painel');
  }
  await page.screenshot({ path: SHOTS + esperado.shot + '-etiquetas.png' });
  ok('lista do painel: linha da reserva com a etiqueta "teste" e linhas de exemplo com "exemplo"');

  // Reenvio do mesmo pedido (mesmo token, mensagem e message_id), pelo
  // contexto da página (cookies e origem iguais). O corpo é o original.
  const origem = new URL(comReserva.url).origin;
  const resp = await page.request.post(comReserva.url, {
    data: comReserva.body,
    headers: { 'Content-Type': 'application/json', Origin: origem, Referer: page.url() },
  });
  if (resp.status() !== 200) throw new Error('o reenvio respondeu HTTP ' + resp.status());
  const reenviada = await resp.json();
  if (!reenviada.booking || reenviada.booking.reservation_id !== b.reservation_id) {
    throw new Error('o reenvio devolveu outra reserva: ' + JSON.stringify(reenviada.booking));
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  const depois = await esperarLinhaDaReserva(b);
  const quantas = linhasDaReserva(depois, b).length;
  if (quantas !== 1) throw new Error(`depois do reenvio a lista tem ${quantas} linhas para ${b.customer_name} ${String(b.time).slice(0, 5)} (esperado 1)`);
  ok('reenvio do mesmo message_id: mesmo reservation_id e continua 1 linha só');
}

try {
  // ── 1. Hero ──────────────────────────────────────────────────────────
  await page.goto('https://seatable.one', { waitUntil: 'domcontentloaded' });
  // Home Liquid Glass (dez/2026): o CTA do herói é "Ver com o meu restaurante".
  const heroCta = page.getByRole('link', { name: /Ver com o meu restaurante/ }).first();
  await heroCta.waitFor();
  await page.screenshot({ path: SHOTS + '01-hero.png' });
  ok('herói com CTA "Ver com o meu restaurante"');
  await heroCta.click();

  // ── 2. Setup: busca + confirmação explícita ─────────────────────────
  await page.waitForURL('**/demo/setup');
  await page.getByPlaceholder('Nome do restaurante').fill(RESTAURANTE);
  await page.getByPlaceholder('Cidade').fill(CIDADE);
  await page.getByRole('button', { name: 'Buscar' }).click();

  // Primeiro card de resultado, seja qual for o nome — o Google fuzzy-matcha
  // ("Cantina do Zeca" → "Zeca Ora Bar") e é exatamente por isso que a
  // confirmação explícita existe.
  const resultado = page.locator('button.w-full.text-left').first();
  await resultado.waitFor({ timeout: 20_000 });
  if (await page.getByText('É este o seu restaurante?').isVisible().catch(() => false)) {
    throw new Error('AUTO-SELECT detectado — a confirmação apareceu sem clique');
  }
  ok('resultado apareceu SEM auto-select');
  await resultado.click();
  await page.getByText('É este o seu restaurante?').waitFor();
  await page.screenshot({ path: SHOTS + '02-confirmacao.png' });
  ok('card "É este o seu restaurante?"');

  // ── 3. Criação sem e-mail ───────────────────────────────────────────
  if (await page.locator('input[type="email"]').count() > 0) {
    throw new Error('GATE DE E-MAIL presente no setup — não deveria existir');
  }
  ok('nenhum campo de e-mail no setup');
  await page.getByRole('button', { name: /Sim, é esse/ }).click();
  await page.waitForURL(/\/demo\/[0-9a-f-]{36}/, { timeout: 45_000 });
  ok('demo criado sem e-mail → ' + new URL(page.url()).pathname.slice(0, 20) + '…');

  // ── 4. Overlay ConversaPrimeiro ─────────────────────────────────────
  const overlay = page.getByRole('dialog');
  await overlay.waitFor({ timeout: 30_000 });
  await overlay.getByText(/Sou a recepcionista IA/).waitFor({ timeout: 20_000 });
  await page.screenshot({ path: SHOTS + '03-overlay-conversa.png' });
  ok('overlay da conversa abriu com a recepcionista IA real');

  // ── 5. Reserva pelo chat ────────────────────────────────────────────
  await overlay.getByRole('button', { name: /Mesa pra 4 sexta/ }).click();
  await overlay.getByText(/nome/i).waitFor({ timeout: 25_000 });
  ok('IA respondeu e pediu o nome');

  const input = overlay.getByPlaceholder(/Digite como se fosse um cliente/);
  await input.fill('Stefano Gebara');
  await input.press('Enter');

  // ── 6. PAYOFF ───────────────────────────────────────────────────────
  // O motor real lê a reserva de volta e só grava depois de um "sim".
  const payoff = overlay.getByText('Reserva de demonstração criada');
  await payoff.waitFor({ timeout: 20_000 }).catch(async () => {
    await input.fill('Sim, pode confirmar a reserva');
    await input.press('Enter');
    await payoff.waitFor({ timeout: 45_000 });
  });
  const verNoPainel = overlay.getByRole('button', { name: 'Ver no painel' });
  await verNoPainel.waitFor();
  await page.screenshot({ path: SHOTS + '04-payoff.png' });
  const b = validarBookings();
  ok('PAYOFF + booking são na rede: ' + b.date + ' ' + b.time + ' ' + b.party_size + 'p ' + b.customer_name);
  await verNoPainel.click();

  // ── 7. Painel: card de payoff + captura ─────────────────────────────
  await page.getByText('Sua IA criou esta reserva de demonstração').waitFor({ timeout: 15_000 });
  await page.getByText('demo web · agora').first().waitFor();
  await page.getByText('Stefano Gebara').first().waitFor();
  ok('painel: card "Sua IA acabou de fechar esta reserva" com a reserva');

  const captura = page.getByText('Gostou? Continue no seu WhatsApp');
  await captura.waitFor();
  await page.screenshot({ path: SHOTS + '05-painel-payoff.png', fullPage: false });
  ok('captura pós-aha presente (WhatsApp primeiro)');

  // ── 8. Captura por e-mail (attach-contact) ──────────────────────────
  await page.getByRole('button', { name: /Prefiro receber o link por e-mail/ }).click();
  await page.locator('input[type="email"]').fill(EMAIL);
  await page.getByRole('button', { name: 'Enviar link' }).click();
  await page.getByText('Enviado! Confira sua caixa de entrada.').waitFor({ timeout: 15_000 });
  await page.screenshot({ path: SHOTS + '06-email-capturado.png' });
  ok(`e-mail capturado via attach-contact (${EMAIL})`);

  // ── 9. Faixa de urgência honesta ────────────────────────────────────
  await page.getByText(/dias restantes/).waitFor();
  ok('faixa "X dias restantes · Manter meus dados"');

  // ── 10-12. A reserva do chat foi gravada, tem etiqueta e não duplica ─
  // "Mesa pra 4 sexta" + nome Stefano Gebara (passo 5).
  await conferirReservaGravada({ partySize: 4, nome: 'Stefano', shot: '07' });

  console.log('\nRESULTADO: PASS — ' + passos.length + ' passos verdes');
} catch (err) {
  await page.screenshot({ path: SHOTS + '99-falha.png', fullPage: true }).catch(() => {});
  console.log('\nRESULTADO: FAIL no passo ' + (passos.length + 1) + ' — ' + err.message);
  console.log('URL atual: ' + page.url());
  process.exitCode = 1;
} finally {
  await browser.close();
}
