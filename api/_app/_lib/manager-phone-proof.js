'use strict';

/**
 * Troca do número de WhatsApp que recebe briefings, alertas e o relatório.
 *
 * Quem manda o código é o dono, do número novo, para a Seatable; nunca o
 * contrário. Fora da janela de 24 h a Meta recusa texto nosso (131047), e a
 * mensagem do dono ainda abre essa janela. É a mesma prova de keep-proof.js.
 *
 * Enquanto o código não chega, manager_phone e manager_whatsapp_verified não
 * mudam: o número atual continua recebendo. O pedido inteiro fica em
 * manager_whatsapp_code como "código:+número", para que os dois troquem juntos.
 *
 * Nunca registra código nem telefone.
 */

const crypto = require('crypto');
const { supabaseAdmin } = require('./supabase');
const { createSecureLogger } = require('./secure-logger');
const { samePhone } = require('./test-mode');
const { phoneForms } = require('./normalize-phone');

const logger = createSecureLogger('ManagerPhoneProof');

const VALID_MS = 10 * 60 * 1000;
// 400000 a 999999: não se parece com hora, data nem número de pessoas.
const CODE = /^[4-9]\d{5}$/;
const E164 = /^\+[1-9]\d{7,14}$/;
const PHONE_TAKEN = 'manager_phone_taken';

const configTable = () => supabaseAdmin.schema('restaurant').from('restaurant_config');

/** "+55 •••• 4321": o começo e o final, o bastante para o dono reconhecer. */
function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length < 8 ? null : `+${digits.slice(0, 2)} •••• ${digits.slice(-4)}`;
}

function readPending(row) {
  const [code, phone] = String(row.manager_whatsapp_code || '').split(':');
  const expiresAt = row.manager_whatsapp_code_expires_at;
  if (!CODE.test(code) || !E164.test(phone || '') || !(new Date(expiresAt) > new Date())) return null;
  return { code, phone, expiresAt };
}

/** O que a tela mostra. O número atual sai mascarado daqui. */
async function managerPhoneStatus(restaurantId) {
  const { data, error } = await configTable()
    .select('manager_phone, manager_whatsapp_verified, manager_whatsapp_code, manager_whatsapp_code_expires_at')
    .eq('id', restaurantId)
    .single();
  if (error) throw new Error('manager phone read failed');
  const pending = readPending(data);
  return {
    phone_masked: maskPhone(data.manager_phone),
    verified: Boolean(data.manager_phone) && data.manager_whatsapp_verified === true,
    pending: pending && { code: pending.code, phone_masked: maskPhone(pending.phone), expires_at: pending.expiresAt },
  };
}

/** Outro restaurante já verificou este número? Com e sem o nono dígito. */
async function isTaken(restaurantId, phone) {
  const { data, error } = await configTable()
    .select('id')
    .in('manager_phone', phoneForms(phone).map(digits => `+${digits}`))
    .eq('manager_whatsapp_verified', true)
    .neq('id', restaurantId)
    .limit(1);
  if (error) throw new Error('manager phone lookup failed');
  return data.length > 0;
}

async function startManagerPhoneChange(restaurantId, phone) {
  if (await isTaken(restaurantId, phone)) throw Object.assign(new Error('taken'), { code: PHONE_TAKEN });
  const code = String(crypto.randomInt(400000, 1000000));
  const { error } = await configTable()
    .update({
      manager_whatsapp_code: `${code}:${phone}`,
      manager_whatsapp_code_expires_at: new Date(Date.now() + VALID_MS).toISOString(),
    })
    .eq('id', restaurantId);
  if (error) throw new Error('manager phone write failed');
}

async function cancelManagerPhoneChange(restaurantId) {
  const { error } = await configTable()
    .update({ manager_whatsapp_code: null, manager_whatsapp_code_expires_at: null })
    .eq('id', restaurantId);
  if (error) throw new Error('manager phone write failed');
}

/**
 * A mensagem do dono: o código, vindo do número que ele digitou. Devolve o
 * idioma e o nome do restaurante uma vez só, quando a troca acontece. Null para
 * todo o resto, erro inclusive: aí é uma mensagem comum.
 */
async function confirmManagerPhoneOnReply(sender, text) {
  const code = typeof text === 'string' ? text.replace(/\s/g, '') : '';
  if (!CODE.test(code) || !sender) return null;
  try {
    const { data: rows, error: readError } = await configTable()
      .select('id, restaurant_name, agent_language, manager_whatsapp_code, manager_whatsapp_code_expires_at')
      .like('manager_whatsapp_code', `${code}:%`);
    if (readError) throw new Error('read failed');
    const mine = (rows || [])
      .map(row => ({ row, pending: readPending(row) }))
      .filter(({ pending }) => pending && samePhone(pending.phone, sender));
    // Dois restaurantes, o mesmo número e o mesmo código: a mensagem não diz qual.
    if (mine.length !== 1) return null;
    const [{ row, pending }] = mine;
    if (await isTaken(row.id, pending.phone)) return null;
    const { data, error } = await configTable()
      .update({
        manager_phone: pending.phone,
        manager_whatsapp_verified: true,
        manager_whatsapp_code: null,
        manager_whatsapp_code_expires_at: null,
      })
      .eq('id', row.id)
      .eq('manager_whatsapp_code', row.manager_whatsapp_code)
      .select('id');
    // 23505 (manager_phone_verified_unique): outro restaurante confirmou agora mesmo.
    if (error) throw new Error(error.code === '23505' ? 'phone taken meanwhile' : 'write failed');
    return data?.length ? { language: row.agent_language || null, restaurantName: row.restaurant_name || null } : null;
  } catch (err) {
    logger.warn('Código do número do gerente não pôde ser conferido', { reason: err.message });
    return null;
  }
}

module.exports = {
  E164, PHONE_TAKEN, managerPhoneStatus, startManagerPhoneChange, cancelManagerPhoneChange, confirmManagerPhoneOnReply,
};
