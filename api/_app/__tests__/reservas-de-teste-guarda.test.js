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
  let mockPeek;
  let mockIsTest;
  let mockRpc;
  let mockFrom;
  let trackUsage;

  beforeEach(() => {
    jest.resetModules();
    mockPeek = jest.fn();
    mockIsTest = jest.fn().mockResolvedValue(false);
    mockRpc = jest.fn().mockResolvedValue({ error: null });
    mockFrom = jest.fn();
    jest.doMock('../_lib/supabase', () => ({
      supabaseAdmin: { rpc: (...a) => mockRpc(...a), from: (...a) => mockFrom(...a) },
    }));
    jest.doMock('../_lib/test-mode', () => ({
      isTestRestaurant: (...a) => mockIsTest(...a),
      peekTestRestaurant: (...a) => mockPeek(...a),
    }));
    jest.doMock('../_lib/secure-logger', () => ({
      createSecureLogger: () => ({ warn: jest.fn(), info: jest.fn(), error: jest.fn() }),
    }));
    ({ trackUsage } = require('../_lib/usage-tracking'));
  });

  test('cache quente + restaurante de teste: não grava nada', async () => {
    mockPeek.mockReturnValue(true);
    await trackUsage('demo-id', 'whatsapp_reservation');
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockIsTest).not.toHaveBeenCalled();
  });

  test('cache quente + restaurante real: rpc começa de forma síncrona', () => {
    mockPeek.mockReturnValue(false);
    trackUsage('real-id', 'whatsapp_reservation'); // sem await
    expect(mockRpc).toHaveBeenCalledWith('increment_usage', expect.objectContaining({
      p_restaurant_id: 'real-id', p_metric_type: 'whatsapp_reservation',
    }));
    expect(mockIsTest).not.toHaveBeenCalled();
  });

  test('cache frio: rpc começa de forma síncrona e a consulta de aquecimento também', () => {
    mockPeek.mockReturnValue(undefined);
    trackUsage('real-id', 'portal_booking'); // sem await
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockIsTest).toHaveBeenCalledWith('real-id');
  });

  test('cache frio: falha da consulta não rejeita trackUsage nem vira rejeição solta', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    mockPeek.mockReturnValue(undefined);
    mockIsTest.mockRejectedValue(new Error('db down'));
    await expect(trackUsage('real-id', 'portal_booking')).resolves.toBeUndefined();
    await new Promise((r) => setImmediate(r));
    process.off('unhandledRejection', unhandled);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(unhandled).not.toHaveBeenCalled();
  });
});

describe('noteTestRestaurant + trackUsage (módulo test-mode real)', () => {
  test('depois de noteTestRestaurant, trackUsage não grava nada, sem consulta ao banco', async () => {
    jest.resetModules();
    jest.dontMock('../_lib/test-mode');
    const rpc = jest.fn().mockResolvedValue({ error: null });
    const from = jest.fn();
    jest.doMock('../_lib/supabase', () => ({ supabaseAdmin: { rpc, from, schema: from } }));
    jest.doMock('../_lib/secure-logger', () => ({
      createSecureLogger: () => ({ warn: jest.fn(), info: jest.fn(), error: jest.fn() }),
    }));
    const { noteTestRestaurant, peekTestRestaurant } = require('../_lib/test-mode');
    const { trackUsage } = require('../_lib/usage-tracking');
    noteTestRestaurant('x');
    expect(peekTestRestaurant('x')).toBe(true);
    await trackUsage('x', 'whatsapp_reservation');
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
    // um restaurante que ninguém semeou continua sendo cobrado
    trackUsage('y', 'whatsapp_reservation');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
