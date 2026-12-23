const mockSend = jest.fn(async () => ({ data: { id: 'x' }, error: null }));
jest.mock('resend', () => ({ Resend: jest.fn(() => ({ emails: { send: mockSend } })) }));

process.env.RESEND_API_KEY = 're_test';
const { sendManagerFallbackEmail } = require('../_lib/email');
const mail = { to: 'dono@exemplo.com', restaurantName: 'Cantina', language: 'pt-BR', kind: 'morning', body: 'Resumo' };

test('the e-mail is labelled with its row, so a bounce can find it', async () => {
  await sendManagerFallbackEmail({ ...mail, messageId: '00000000-0000-4000-8000-000000000001' });
  expect(mockSend.mock.calls[0][0].tags).toEqual([{ name: 'manager_message', value: '00000000-0000-4000-8000-000000000001' }]);
});

test('without a row there is no label', async () => {
  mockSend.mockClear();
  await sendManagerFallbackEmail(mail);
  expect(mockSend.mock.calls[0][0]).not.toHaveProperty('tags');
});
