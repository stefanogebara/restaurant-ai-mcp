#!/usr/bin/env node
'use strict';

// Proves the reservations_set_is_test trigger. Everything happens inside one
// transaction that is rolled back, so no row stays. Needs the migration
// 20261220120000_reservas_de_teste.sql applied to the target database.
// Connection: the standard PG* variables (PGHOST, PGUSER, PGPASSWORD, ...).
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { Client } = require('pg');

if (!process.env.PGHOST) throw new Error('Set PGHOST (and the other PG* variables)');

const hours = Object.fromEntries(
  ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
    .map(day => [day, { is_open: true, open_time: '09:00', close_time: '23:00' }])
);

async function main() {
  const db = new Client({ application_name: 'reserva-de-teste' });
  await db.connect();
  let passed = 0;
  const check = (name, actual, expected) => {
    assert.equal(actual, expected, name);
    passed += 1;
    console.log(`ok - ${name}`);
  };
  try {
    await db.query('BEGIN');
    const restaurant = async (isDemo) => {
      const id = randomUUID();
      // Every NOT NULL column without a default is given (checked against
      // production on 20/12/2026). restaurant_type takes the enum's first label.
      await db.query(`INSERT INTO restaurant.restaurant_config
        (id,user_id,restaurant_name,restaurant_type,city,country,email,phone,agent_language,slug,
         is_active,timezone,business_hours,average_dining_duration_minutes,reservation_settings,is_demo)
        VALUES ($1,gen_random_uuid(),'Checagem de teste',
          (SELECT e.enumlabel::public.restaurant_type FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
            WHERE t.typname = 'restaurant_type' ORDER BY e.enumsortorder LIMIT 1),
          'São Paulo','BR',$4,'N/A','pt-BR',$5,
          false,'America/Sao_Paulo',$2::jsonb,90,'{"max_party_size":8}',$3)`,
      [id, JSON.stringify(hours), isDemo, `checagem+${id.slice(0, 8)}@seatable.one`, `checagem-${id.slice(0, 8)}`]);
      return id;
    };
    const book = async (restaurantId, isTest) => (await db.query(`INSERT INTO public.reservations
      (id,restaurant_id,reservation_id,customer_name,customer_phone,date,time,party_size,status,is_test)
      VALUES ($1,$2,$3,'Guest','+5511999002121','2099-01-01','19:00',2,'confirmed',$4)
      RETURNING id,is_test`,
    [randomUUID(), restaurantId, `RES-20990101-${randomBytes(9).toString('base64url')}`, isTest])).rows[0];

    const demo = await restaurant(true);
    const real = await restaurant(false);

    const a = await book(demo, false);
    check('test restaurant, is_test:false written -> reads back true', a.is_test, true);

    const b = await book(real, true);
    check('real restaurant, is_test:true written -> reads back false', b.is_test, false);

    await db.query('UPDATE public.reservations SET is_test = false WHERE id = $1', [a.id]);
    const after = (await db.query('SELECT is_test FROM public.reservations WHERE id = $1', [a.id])).rows[0];
    check('update is_test to false on a test booking -> stays true', after.is_test, true);

    console.log(`${passed} de 3`);
    assert.equal(passed, 3);
  } finally {
    await db.query('ROLLBACK').catch(() => {});
    await db.end();
  }
}

main().catch(err => { console.error(err.message); process.exit(1); });
