/**
 * POST /api/manager-whatsapp-verify: o número de WhatsApp que recebe briefings,
 * alertas e o relatório semanal.
 *
 * Body: { action }
 *   status            número atual mascarado e o pedido em aberto, se houver
 *   start   + phone   abre o pedido e devolve o código, que o dono manda do
 *                     número novo para a Seatable (_lib/manager-phone-proof.js)
 *   cancel            desiste; o número atual nunca deixou de valer
 *
 * As três respondem o estado depois da ação. Nunca registra código nem telefone.
 */
const { verifyJWT } = require('./_lib/auth');
const { createSecureLogger } = require('./_lib/secure-logger');
const { checkRateLimit } = require('./_lib/rate-limit');
const {
  E164, PHONE_TAKEN, managerPhoneStatus, startManagerPhoneChange, cancelManagerPhoneChange,
} = require('./_lib/manager-phone-proof');

const logger = createSecureLogger('manager-whatsapp-verify');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const user = await verifyJWT((req.headers.authorization || '').replace('Bearer ', ''));
    if (!user?.restaurant_id) return res.status(401).json({ error: 'Authentication required' });
    const restaurantId = user.restaurant_id;
    const { action, phone } = req.body || {};
    if (!['status', 'start', 'cancel'].includes(action)) {
      return res.status(400).json({ error: 'action must be status, start or cancel' });
    }

    const limit = await checkRateLimit(`restaurant:${restaurantId}`, action === 'start' ? 'otp-send' : 'manager_phone_check');
    if (!limit.allowed) {
      res.setHeader('Retry-After', limit.resetSeconds);
      return res.status(429).json({ error: 'Too Many Requests', message: limit.message, retryAfter: limit.resetSeconds });
    }

    if (action === 'start') {
      if (typeof phone !== 'string' || !E164.test(phone)) {
        return res.status(400).json({ error: 'Phone must be in E.164 format (e.g., +15551234567)', code: 'invalid_phone' });
      }
      await startManagerPhoneChange(restaurantId, phone);
    }
    if (action === 'cancel') await cancelManagerPhoneChange(restaurantId);

    return res.status(200).json(await managerPhoneStatus(restaurantId));
  } catch (err) {
    if (err.code === PHONE_TAKEN) {
      return res.status(409).json({
        error: 'Phone already linked to another restaurant. Use a different number or contact support to release it.',
        code: PHONE_TAKEN,
      });
    }
    logger.error('verify error', { error: err.message });
    return res.status(500).json({ error: 'Internal error' });
  }
};
