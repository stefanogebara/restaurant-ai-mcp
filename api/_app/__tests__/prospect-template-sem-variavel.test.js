/**
 * O `racha_toque2` foi aprovado na Meta SEM variável, e o sequencer sempre
 * mandava o nome do lead. A Meta recusou todos os envios (132000) de 31/07 a
 * 24/12/2026: cerca de 430 leads ficaram sem o segundo toque.
 *
 * O envio aqui é o `sendTemplateMessage` de verdade; só a rede é simulada, com
 * a resposta que a produção registrou.
 */

process.env.PROSPECTING_DRY_RUN = 'false';
process.env.PROSPECTING_PHONE_NUMBER_ID = 'PNUM';
process.env.WHATSAPP_ACCESS_TOKEN = 'token-de-teste';

const LEAD = { id: 'lead-1', name: 'Casa Teste', whatsapp_phone: '+5511900000000', touch_count: 1 };

const resposta = (ok, corpo) => ({ ok, json: async () => corpo });
const ACEITO = resposta(true, { messages: [{ id: 'wamid.OK' }] });
const recusa = (code) => resposta(false, { error: { code, message: `(#${code}) recusado` } });

/** Quantos parâmetros o template espera: é a Meta quem conta. */
const metaEspera = (n) => async (_url, { body }) => {
  const enviados = JSON.parse(body).template.components[0]?.parameters?.length || 0;
  return enviados === n ? ACEITO : recusa(132000);
};

function montar(fetchFalso) {
  jest.resetModules();
  const storeMessage = jest.fn(async () => true);
  const consumeSendSlot = jest.fn(async () => ({ allowed: true, count: 1, cap: 100 }));
  global.fetch = jest.fn(fetchFalso);

  jest.doMock('../_lib/secure-logger', () => ({
    createSecureLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }),
  }));
  jest.doMock('../_lib/prospecting/routing', () => ({ getProspectingPhoneNumberId: () => 'PNUM' }));
  jest.doMock('../_lib/cron-config', () => ({ isCronEnabled: async () => true }));
  jest.doMock('../_lib/prospecting/prospect-warmup', () => ({ consumeSendSlot }));
  jest.doMock('../_lib/prospecting/prospect-hours', () => ({ dentroDaJanelaDisparo: () => true }));
  jest.doMock('../_lib/prospecting/falha-de-entrega', () => ({ templateFalhou: async () => null }));
  jest.doMock('../_lib/supabase', () => {
    const q = { update: () => q, eq: () => q, lte: () => q, select: async () => ({ data: [{ id: LEAD.id }] }) };
    return { supabaseAdmin: { from: () => q } };
  });
  jest.doMock('../_lib/prospecting/prospect-store', () => ({
    isOptedOut: async () => false,
    patchLead: async () => true,
    recordEvent: async () => true,
    selectDueTouches: async () => [LEAD],
    listTemplates: async () => [
      { variant_label: 'B', meta_template_name: 'racha_toque2', template_lang: 'pt_BR', active: true },
    ],
    storeMessage,
  }));

  return { seq: require('../_lib/prospecting/sequencer'), storeMessage, consumeSendSlot };
}

const parametros = () => global.fetch.mock.calls.map(
  ([, { body }]) => (JSON.parse(body).template.components[0]?.parameters || []).map((p) => p.text),
);

const fetchOriginal = global.fetch;
afterEach(() => { global.fetch = fetchOriginal; jest.resetModules(); });

describe('dispatchFollowups — template com e sem variável', () => {
  it('sem variável: a Meta recusa o nome e o toque sai sem ele, gastando uma vaga só', async () => {
    const { seq, storeMessage, consumeSendSlot } = montar(metaEspera(0));
    const r = await seq.dispatchFollowups({ limit: 1 });

    expect(r).toMatchObject({ sent: 1, failed: 0 });
    expect(parametros()).toEqual([['Casa Teste'], []]);
    expect(storeMessage).toHaveBeenCalledTimes(1);
    expect(consumeSendSlot).toHaveBeenCalledTimes(1);
  });

  it('com variável: o nome vai na primeira e não há segunda tentativa', async () => {
    const { seq } = montar(metaEspera(1));
    const r = await seq.dispatchFollowups({ limit: 1 });

    expect(r).toMatchObject({ sent: 1, failed: 0 });
    expect(parametros()).toEqual([['Casa Teste']]);
  });

  it('outra recusa da Meta não é reenviada', async () => {
    const { seq } = montar(async () => recusa(131049));
    const r = await seq.dispatchFollowups({ limit: 1 });

    expect(r).toMatchObject({ sent: 0, failed: 1 });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('resultado ambíguo (rede caiu) NUNCA é reenviado: pode ter chegado', async () => {
    const { seq } = montar(async () => { throw new Error('network timeout'); });
    const r = await seq.dispatchFollowups({ limit: 1 });

    expect(r.sent).toBe(0);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('template que espera duas variáveis: para na segunda recusa', async () => {
    const { seq } = montar(metaEspera(2));
    const r = await seq.dispatchFollowups({ limit: 1 });

    expect(r).toMatchObject({ sent: 0, failed: 1 });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});
