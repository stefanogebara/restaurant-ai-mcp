'use strict';

/**
 * Guarda: crons e serviços de acompanhamento ignoram reserva de teste.
 *
 * Um restaurante de teste (is_demo) tem reservas com is_test = true. Nenhum
 * job agendado pode agir sobre elas nem contá-las. O teste estático falha se
 * um arquivo consulta `reservations` sem `.eq('is_test', false)`.
 *
 * Limite: o teste confere o arquivo, não cada consulta. Em arquivo com mais
 * de uma consulta, a revisão confere cada uma (ver relatório da tarefa).
 */

const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..');
const CRONS_DIR = path.join(APP, '_crons');

// Arquivo -> motivo escrito de não filtrar.
const ALLOW_LIST = {
  'cleanup-expired-demos.js':
    'Apaga o restaurante de demo vencido com todas as reservas. Precisa ver as linhas de teste.',
};

const QUERY = ".from('reservations')";
const FILTER = ".eq('is_test', false)";

function filesToCheck() {
  const crons = fs.readdirSync(CRONS_DIR)
    .filter((f) => f.endsWith('.js'))
    .map((f) => path.join(CRONS_DIR, f));
  return [...crons, path.join(APP, '_services', 'feedbackService.js')];
}

describe('reservas de teste: crons e serviços', () => {
  test('todo arquivo que consulta reservations filtra is_test (exceto a lista permitida)', () => {
    const offenders = filesToCheck()
      .filter((file) => !(path.basename(file) in ALLOW_LIST))
      .filter((file) => {
        const src = fs.readFileSync(file, 'utf8');
        return src.includes(QUERY) && !src.includes(FILTER);
      })
      .map((file) => path.relative(APP, file));
    expect(offenders).toEqual([]);
  });

  test('cada entrada da lista permitida tem motivo e ainda consulta reservations', () => {
    for (const [name, reason] of Object.entries(ALLOW_LIST)) {
      expect(reason.length).toBeGreaterThan(10);
      const src = fs.readFileSync(path.join(CRONS_DIR, name), 'utf8');
      expect(src.includes(QUERY)).toBe(true);
    }
  });
});

describe('trackUsage e restaurante de teste', () => {
  let mockIsTest;
  let mockRpc;
  let mockFrom;
  let trackUsage;

  beforeEach(() => {
    jest.resetModules();
    mockIsTest = jest.fn();
    mockRpc = jest.fn().mockResolvedValue({ error: null });
    mockFrom = jest.fn();
    jest.doMock('../_lib/supabase', () => ({
      supabaseAdmin: { rpc: (...a) => mockRpc(...a), from: (...a) => mockFrom(...a) },
    }));
    jest.doMock('../_lib/test-mode', () => ({ isTestRestaurant: (...a) => mockIsTest(...a) }));
    jest.doMock('../_lib/secure-logger', () => ({
      createSecureLogger: () => ({ warn: jest.fn(), info: jest.fn(), error: jest.fn() }),
    }));
    ({ trackUsage } = require('../_lib/usage-tracking'));
  });

  test('restaurante de teste: não grava nada', async () => {
    mockIsTest.mockResolvedValue(true);
    await trackUsage('demo-id', 'whatsapp_reservation');
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  test('restaurante real: grava como antes', async () => {
    mockIsTest.mockResolvedValue(false);
    await trackUsage('real-id', 'whatsapp_reservation');
    expect(mockRpc).toHaveBeenCalledWith('increment_usage', expect.objectContaining({
      p_restaurant_id: 'real-id', p_metric_type: 'whatsapp_reservation',
    }));
  });

  test('erro ao ler o modo de teste: grava como antes (uso real não se perde)', async () => {
    mockIsTest.mockRejectedValue(new Error('db down'));
    await expect(trackUsage('real-id', 'portal_booking')).resolves.toBeUndefined();
    expect(mockRpc).toHaveBeenCalledTimes(1);
  });
});
