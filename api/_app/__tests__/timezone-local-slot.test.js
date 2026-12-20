'use strict';

// Audit 2026-11-11, F3: a slot is a wall-clock time in the restaurant's zone,
// never the server's (production runs in UTC). localSlotToInstant reads it;
// the late-reservation cron uses it. The booking rule itself is SQL
// (guest_slot_status) on every channel since 20/12/2026, so the JavaScript
// copy of the rule and its tests were removed.

const { localSlotToInstant } = require('../_lib/timezone');

describe('localSlotToInstant', () => {
  test.each([
    ['2026-11-24', '19:00', 'America/Sao_Paulo', '2026-11-24T22:00:00.000Z'],
    ['2026-07-01', '19:00', 'Europe/Madrid', '2026-07-01T17:00:00.000Z'],
    ['2026-07-01', '19:00:00', 'Europe/Madrid', '2026-07-01T17:00:00.000Z'],
    ['2026-07-01', '12:00', 'UTC', '2026-07-01T12:00:00.000Z'],
  ])('%s %s in %s is %s', (date, time, zone, iso) => {
    expect(localSlotToInstant(date, time, zone).toISOString()).toBe(iso);
  });

  test.each([
    ['2026-03-29', '02:30', 'Europe/Madrid', 'does not exist (daylight-saving gap)'],
    ['2026-07-01', '24:00', 'UTC', 'is not a time'],
    ['2026-07-01', '25:00', 'UTC', 'is not a time'],
    ['2026-07-01', '7pm', 'UTC', 'is not HH:MM'],
    ['2026-07-01', '19:00', 'Mars/Base', 'has an unknown zone'],
  ])('%s %s in %s is refused: it %s', (date, time, zone) => {
    expect(localSlotToInstant(date, time, zone)).toBeNull();
  });
});
