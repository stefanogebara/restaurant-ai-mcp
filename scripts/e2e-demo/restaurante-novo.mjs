/**
 * E2E do caminho "restaurante novo" (F4) em produção: nome inexistente →
 * 3 perguntas (cozinha/horário/clima) → recepcionista nasce configurada →
 * ela responde com OS HORÁRIOS QUE O DONO CONFIGUROU → reserva → payoff →
 * a reserva foi GRAVADA (web-chat), aparece na lista com a etiqueta "teste" e
 * o reenvio do mesmo pedido não cria outra linha. 10 passos.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'fs';

const SHOTS = new URL('./shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const passos = [];
function ok(nome) { passos.push(nome); console.log(`✓ ${nome}`); }

const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || undefined });
const page = await (await browser.newContext({ locale: 'pt-BR', viewport: { width: 1400, height: 900 } })).newPage();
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
  await page.goto('https://seatable.one/demo/setup', { waitUntil: 'domcontentloaded' });
  // Nome deliberadamente inexistente e não-fuzzy-matchável
  await page.getByPlaceholder('Nome do restaurante').fill('Zebrallina Kftz 9931');
  await page.getByPlaceholder('Cidade').fill('Sorocaba');
  await page.getByRole('button', { name: 'Buscar' }).click();

  // Formulário de 08/11/2026: duas abas ("Já está aberto" / "Restaurante novo").
  // Sem resultado no Google, a busca cai na aba "Restaurante novo"; se não cair,
  // o roteiro clica nela. As 3 perguntas ficam em "Personalizar (opcional)".
  const personalizar = page.getByText('Personalizar (opcional)');
  const abaNovo = page.getByRole('button', { name: 'Restaurante novo' });
  await personalizar.waitFor({ timeout: 20_000 }).catch(async () => {
    await abaNovo.click();
    await personalizar.waitFor({ timeout: 10_000 });
  });
  await personalizar.click();
  ok('aba "Restaurante novo" com "Personalizar (opcional)" aberta');

  // 3 perguntas: cozinha Pizzaria, horário 18–23 (defaults 12/23 → mudo o open), clima romântico+animado
  await page.getByRole('button', { name: 'Pizzaria' }).click();
  const selects = page.locator('select');
  await selects.first().selectOption('18:00');
  await page.getByRole('button', { name: 'Romântico' }).click();
  await page.getByRole('button', { name: 'Animado' }).click();
  await page.screenshot({ path: SHOTS + '10-novo-perguntas.png' });
  ok('3 perguntas respondidas (Pizzaria · 18:00–23:00 · romântico+animado)');

  await page.getByRole('button', { name: /^Criar (minha )?recepcionista$/ }).click();
  await page.waitForURL(/\/demo\/[0-9a-f-]{36}/, { timeout: 45_000 });
  ok('demo manual criado');

  const overlay = page.getByRole('dialog');
  await overlay.waitFor({ timeout: 30_000 });
  await overlay.getByText(/Sou a recepcionista IA/).waitFor({ timeout: 20_000 });
  ok('overlay abriu para o restaurante novo');

  // A pergunta-chave: ela sabe os horários que o dono ACABOU de configurar?
  const input = overlay.getByPlaceholder(/Digite como se fosse um cliente/);
  await input.fill('Que horas vocês abrem?');
  await input.press('Enter');
  await overlay.getByText(/18/).waitFor({ timeout: 30_000 });
  const resposta = await overlay.locator('div').filter({ hasText: /18/ }).last().innerText().catch(() => '');
  await page.screenshot({ path: SHOTS + '11-novo-horarios.png' });
  ok('IA respondeu com os horários configurados (18h) — trecho: ' + resposta.slice(0, 80).replace(/\n/g, ' '));

  // Fecha a reserva
  await input.fill('Quero uma mesa pra 2 sexta às 20h');
  await input.press('Enter');
  await overlay.getByText(/nome/i).waitFor({ timeout: 30_000 });
  await input.fill('Zilda Nascimento');
  await input.press('Enter');
  // O motor real lê a reserva de volta e só grava depois de um "sim" (no
  // WhatsApp o cliente responde ou toca num botão). Se o payoff não vier
  // direto, o visitante confirma uma vez.
  const payoff = overlay.getByText('Reserva de demonstração criada');
  await payoff.waitFor({ timeout: 20_000 }).catch(async () => {
    await input.fill('Sim, pode confirmar a reserva');
    await input.press('Enter');
    await payoff.waitFor({ timeout: 45_000 });
  });
  await page.screenshot({ path: SHOTS + '12-novo-payoff.png' });
  const b = validarBookings();
  ok('PAYOFF também no restaurante novo — booking são: ' + b.date + ' ' + b.time + ' ' + b.party_size + 'p');

  await overlay.getByRole('button', { name: 'Ver no painel' }).click();
  await page.getByText('Sua IA criou esta reserva de demonstração').waitFor({ timeout: 15_000 });
  await page.getByText('Configurada por você, agora mesmo').waitFor({ timeout: 10_000 });
  await page.screenshot({ path: SHOTS + '13-novo-painel.png' });
  ok('painel sem espelho do Google: card "Configurada por você, agora mesmo"');

  // A reserva do chat foi gravada, tem etiqueta e não duplica.
  // "mesa pra 2 sexta às 20h" + nome Zilda Nascimento.
  await conferirReservaGravada({ partySize: 2, horaPrefixo: '20:00', nome: 'Zilda', shot: '14' });

  console.log('\nRESULTADO: PASS — ' + passos.length + ' passos verdes');
} catch (err) {
  await page.screenshot({ path: SHOTS + '98-novo-falha.png', fullPage: true }).catch(() => {});
  console.log('\nRESULTADO: FAIL no passo ' + (passos.length + 1) + ' — ' + err.message.split('\n')[0]);
  console.log('URL: ' + page.url());
  process.exitCode = 1;
} finally {
  await browser.close();
}
