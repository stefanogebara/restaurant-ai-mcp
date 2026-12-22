'use strict';

// The saved history lost every message that repeated an earlier one. Guests
// say "Sim" more than once, so the model read confirmations with no yes before
// them, and learned to confirm by itself (seen live on 22/12/2026).
let mockRow;
let mockSaved;
jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ info() {}, warn() {}, error() {} }) }));
jest.mock('../_lib/central-supabase', () => ({ isCentralConfigured: () => true, centralSupabase: { from: () => ({
  select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { conversation_history: mockRow }, error: null }) }) }),
  update: patch => ({ eq: async () => { mockSaved = patch.conversation_history; return { error: null }; } }),
}) } }));

const { updateSessionConversationHistory } = require('../_lib/whatsapp-sessions');
const user = content => ({ role: 'user', content });
const ai = content => ({ role: 'assistant', content });
const append = pair => updateSessionConversationHistory('s-1', [], { appendMessages: pair });

test('a repeated yes stays in the history', async () => {
  mockRow = [user('Mesa sexta'), ai('Confirma?'), user('Sim'), ai('Confirmada A'), user('Outra, sábado'), ai('Confirma sábado?')];
  await append([user('Sim'), ai('Confirmada B')]);
  expect(mockSaved).toEqual([...mockRow, user('Sim'), ai('Confirmada B')]);
});

test('two long replies with the same beginning both stay', async () => {
  const start = 'x'.repeat(120);
  mockRow = [user('a'), ai(`${start} sexta`)];
  await append([user('b'), ai(`${start} sábado`)]);
  expect(mockSaved).toHaveLength(4);
});

test('the same pair saved twice in a row is one pair, and the limit is twenty', async () => {
  mockRow = Array.from({ length: 20 }, (_, i) => (i % 2 ? ai(`r${i}`) : user(`p${i}`)));
  await append(mockRow.slice(-2));
  expect(mockSaved).toEqual(mockRow);
  await append([user('novo'), ai('ok')]);
  expect(mockSaved).toHaveLength(20);
  expect(mockSaved.at(-1)).toEqual(ai('ok'));
});
