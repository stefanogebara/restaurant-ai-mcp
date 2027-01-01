'use strict';

// A guest who answers SAIR (or STOP, PARAR, BAJA) must stop getting
// promotional WhatsApp messages. Meta delivers the sender as digits only
// ("5511987654321") and a booking stores "+5511987654321", so a comparison of
// the two strings as they are never matched: every case here uses two
// different forms of one number on purpose.

let mockRows = [];
let mockError = null;
const mockUpsert = jest.fn(() => Promise.resolve({ error: null }));
const mockRecipients = jest.fn();
const mockOptIn = jest.fn(() => Promise.resolve({ error: null }));
jest.mock('../_lib/db/clients', () => ({
  supabaseAdmin: {
    from: table => {
      if (table === 'campaign_recipients') {
        const chain = { update: v => { mockRecipients(v); return chain; }, eq: () => chain,
          in: (_c, forms) => { mockRecipients(forms); return Promise.resolve({ error: null }); } };
        return chain;
      }
      const chain = { select: () => chain, eq: () => chain, upsert: (...a) => mockUpsert(...a),
        update: v => ({ eq: () => ({ eq: () => ({ in: (_c, phones) => mockOptIn(v, phones) }) }) }),
        then: (ok, fail) => Promise.resolve({ data: mockRows, error: mockError }).then(ok, fail) };
      return chain;
    },
  },
}));

const { marketingSendAllowed, optedOutAmong, recordMarketingOptOut, recordMarketingOptIn, optOutFooter, optOutButton, optInButton } = require('../_lib/marketing-consent');
const R = '11111111-1111-4111-8111-111111111111';

beforeEach(() => { mockRows = []; mockError = null; jest.clearAllMocks(); });

describe('marketingSendAllowed', () => {
  test('a guest who never opted out may get a promotional message', async () => {
    expect(await marketingSendAllowed(R, '+5511987654321')).toEqual({ allowed: true });
  });

  test('an opt-out saved as digits blocks the booking number written with a plus', async () => {
    mockRows = [{ customer_phone: '5511987654321' }];
    expect(await marketingSendAllowed(R, '+55 (11) 98765-4321')).toEqual({ allowed: false, reason: 'opted_out' });
  });

  test('an opt-out from a Brazilian number without the ninth digit blocks the number with it', async () => {
    mockRows = [{ customer_phone: '551187654321' }];
    expect((await marketingSendAllowed(R, '+5511987654321')).allowed).toBe(false);
  });

  test('another guest is not blocked', async () => {
    mockRows = [{ customer_phone: '5511987654321' }];
    expect((await marketingSendAllowed(R, '+5511912345678')).allowed).toBe(true);
  });

  test('when the list cannot be read, nothing promotional is sent', async () => {
    mockError = { message: 'boom' };
    expect(await marketingSendAllowed(R, '+5511987654321')).toEqual({ allowed: false, reason: 'unknown' });
  });

  test('no restaurant or no phone: not sent', async () => {
    expect((await marketingSendAllowed(null, '+5511987654321')).allowed).toBe(false);
    expect((await marketingSendAllowed(R, '')).allowed).toBe(false);
  });
});

test('optedOutAmong returns the phones as the caller wrote them', async () => {
  mockRows = [{ customer_phone: '5511987654321' }];
  const out = await optedOutAmong(R, ['+5511987654321', '+5511912345678']);
  expect([...out]).toEqual(['+5511987654321']);
});

test('recordMarketingOptOut saves one form of the number and closes pending campaign sends in every form', async () => {
  expect(await recordMarketingOptOut(R, '5511987654321')).toBe(true);
  expect(mockUpsert.mock.calls[0][0]).toMatchObject({ restaurant_id: R, customer_phone: '+5511987654321',
    consent_type: 'marketing', opted_in: false });
  expect(mockRecipients).toHaveBeenCalledWith({ status: 'opted_out' });
  expect(mockRecipients.mock.calls[1][0]).toEqual(expect.arrayContaining(['5511987654321', '+5511987654321']));
});

test('recordMarketingOptOut says so when the save fails', async () => {
  mockUpsert.mockResolvedValueOnce({ error: { message: 'boom' } });
  expect(await recordMarketingOptOut(R, '5511987654321')).toBe(false);
});

test('the footer names the word in the guest\'s language', () => {
  expect(optOutFooter('pt')).toContain('SAIR');
  expect(optOutFooter('es')).toContain('BAJA');
  expect(optOutFooter('en')).toContain('STOP');
});

describe('recordMarketingOptIn (VOLTAR)', () => {
  test('a guest who opted out is put back, whatever form the number was saved in', async () => {
    mockRows = [{ customer_phone: '+5511987654321' }, { customer_phone: '+5511912345678' }];
    expect(await recordMarketingOptIn(R, '5511987654321')).toBe('restored');
    expect(mockOptIn).toHaveBeenCalledTimes(1);
    expect(mockOptIn.mock.calls[0][0]).toMatchObject({ opted_in: true });
    expect(mockOptIn.mock.calls[0][0].opted_in_at).toEqual(expect.any(String));
    expect(mockOptIn.mock.calls[0][1]).toEqual(['+5511987654321']);
  });

  test('a guest who never opted out: nothing is written', async () => {
    mockRows = [{ customer_phone: '+5511912345678' }];
    expect(await recordMarketingOptIn(R, '5511987654321')).toBe('not_opted_out');
    expect(mockOptIn).not.toHaveBeenCalled();
  });

  test('a failed read or a failed write says failed', async () => {
    mockError = { message: 'boom' };
    expect(await recordMarketingOptIn(R, '5511987654321')).toBe('failed');
    mockError = null;
    mockRows = [{ customer_phone: '+5511987654321' }];
    mockOptIn.mockResolvedValueOnce({ error: { message: 'boom' } });
    expect(await recordMarketingOptIn(R, '5511987654321')).toBe('failed');
  });

  test('no restaurant or no phone: not_opted_out, nothing read', async () => {
    expect(await recordMarketingOptIn(null, '5511987654321')).toBe('not_opted_out');
    expect(await recordMarketingOptIn(R, '')).toBe('not_opted_out');
  });
});

test('the buttons: at most 20 characters, in the guest\'s language, Portuguese... English by default', () => {
  expect(optOutButton('pt-BR')).toEqual({ id: 'kw_SAIR', title: 'Sair das promoções' });
  expect(optOutButton('es')).toEqual({ id: 'kw_BAJA', title: 'Darme de baja' });
  expect(optOutButton('fr')).toEqual({ id: 'kw_STOP', title: 'Stop promotions' });
  expect(optInButton('pt')).toEqual({ id: 'kw_VOLTAR', title: 'Voltar a receber' });
  for (const lang of ['pt', 'es', 'en']) {
    expect(optOutButton(lang).title.length).toBeLessThanOrEqual(20);
    expect(optInButton(lang).title.length).toBeLessThanOrEqual(20);
  }
});
