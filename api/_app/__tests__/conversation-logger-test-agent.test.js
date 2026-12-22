'use strict';

/**
 * O evento de fim de chamada do agente de teste compartilhado não é de nenhum
 * restaurante: é confirmado (200) sem ler nem escrever no banco. Um 500 ali
 * pode fazer o ElevenLabs parar de entregar os eventos dos agentes reais.
 */
const mockFrom = jest.fn(() => { throw new Error('database reached'); });
const mockByAgentId = jest.fn();
const mockById = jest.fn();
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: { from: (...args) => mockFrom(...args) } }));
jest.mock('../_lib/restaurant-loader', () => ({
  getRestaurantByAgentId: (...args) => mockByAgentId(...args),
  getRestaurantById: (...args) => mockById(...args),
}));
jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }) }));
jest.mock('../_services/memoryExtractor', () => ({ extractMemoriesFromConversation: jest.fn() }));

const { ingestCompletedConversation } = require('../_services/conversationLogger');

const evento = { conversation_id: 'c1', agent_id: 'agent_test', status: 'done' };

beforeEach(() => { jest.clearAllMocks(); });
afterEach(() => { delete process.env.ELEVENLABS_TEST_AGENT_ID; });

function semBanco() {
  expect(mockFrom).not.toHaveBeenCalled();
  expect(mockByAgentId).not.toHaveBeenCalled();
  expect(mockById).not.toHaveBeenCalled();
}

test('test agent event is acknowledged and writes nothing', async () => {
  process.env.ELEVENLABS_TEST_AGENT_ID = 'agent_test';
  await expect(ingestCompletedConversation(evento)).resolves.toEqual({ ingested: false, reason: 'test_agent' });
  semBanco();
});

test('also for a failed call, a known restaurant and an env value with a line break', async () => {
  process.env.ELEVENLABS_TEST_AGENT_ID = 'agent_test\n';
  await expect(ingestCompletedConversation({ ...evento, status: 'failed' }, { restaurantId: 'r1' }))
    .resolves.toEqual({ ingested: false, reason: 'test_agent' });
  semBanco();
});

test('an unset or blank test agent id does not skip any event', async () => {
  for (const valor of [undefined, '', '  ']) {
    if (valor === undefined) delete process.env.ELEVENLABS_TEST_AGENT_ID;
    else process.env.ELEVENLABS_TEST_AGENT_ID = valor;
    await expect(ingestCompletedConversation(evento)).rejects.toThrow('database reached');
    await expect(ingestCompletedConversation({ ...evento, agent_id: undefined }))
      .rejects.toThrow('Invalid completed conversation');
  }
});
