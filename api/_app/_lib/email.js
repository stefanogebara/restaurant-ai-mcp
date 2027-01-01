const { Resend } = require('resend');
const { createSecureLogger } = require('./secure-logger');
const logger = createSecureLogger('EmailService');

// Lazy-init Resend client
let resendClient = null;
function getResendClient() {
  if (!resendClient && process.env.RESEND_API_KEY) {
    resendClient = new Resend(process.env.RESEND_API_KEY);
  }
  return resendClient;
}

const FROM_ADDRESS = 'Seatable <bookings@seatable.one>';

// Email translation strings per language
const EMAIL_STRINGS = {
  en: {
    confirmSubject: (name) => `Reservation Confirmed — ${name}`,
    confirmTitle: 'Your reservation is confirmed!',
    confirmGreeting: (name) => `Hi ${name}, here are your booking details:`,
    cancelSubject: (name) => `Reservation Cancelled — ${name}`,
    cancelTitle: 'Reservation Cancelled',
    cancelGreeting: (name) => `Hi ${name}, your reservation has been cancelled.`,
    modifySubject: (name) => `Reservation Updated — ${name}`,
    modifyTitle: 'Reservation Updated',
    modifyGreeting: (name) => `Hi ${name}, your reservation has been updated. Here are the current details:`,
    restaurant: 'Restaurant',
    date: 'Date',
    time: 'Time',
    partySize: 'Party Size',
    confirmationId: 'Confirmation ID',
    specialRequests: 'Special Requests',
    reason: 'Reason',
    whatChanged: 'What Changed',
    guest: 'guest',
    guests: 'guests',
    modifyContact: 'Need to make further changes? Contact the restaurant directly.',
    cancelContact: 'Would you like to rebook? Contact the restaurant directly or visit our booking page.',
    confirmContact: 'Need to modify or cancel? Contact the restaurant directly.',
    dateLocale: 'en-US',
  },
  pt: {
    confirmSubject: (name) => `Reserva Confirmada — ${name}`,
    confirmTitle: 'Sua reserva está confirmada!',
    confirmGreeting: (name) => `Olá ${name}, aqui estão os detalhes da sua reserva:`,
    cancelSubject: (name) => `Reserva Cancelada — ${name}`,
    cancelTitle: 'Reserva Cancelada',
    cancelGreeting: (name) => `Olá ${name}, sua reserva foi cancelada.`,
    modifySubject: (name) => `Reserva Atualizada — ${name}`,
    modifyTitle: 'Reserva Atualizada',
    modifyGreeting: (name) => `Olá ${name}, sua reserva foi atualizada. Confira os detalhes:`,
    restaurant: 'Restaurante',
    date: 'Data',
    time: 'Horário',
    partySize: 'Número de Pessoas',
    confirmationId: 'ID de Confirmação',
    specialRequests: 'Pedidos Especiais',
    reason: 'Motivo',
    whatChanged: 'O que Mudou',
    guest: 'pessoa',
    guests: 'pessoas',
    modifyContact: 'Precisa fazer mais alterações? Entre em contato diretamente com o restaurante.',
    cancelContact: 'Gostaria de reservar novamente? Entre em contato com o restaurante ou visite nossa página de reservas.',
    confirmContact: 'Precisa modificar ou cancelar? Entre em contato diretamente com o restaurante.',
    dateLocale: 'pt-BR',
  },
  es: {
    confirmSubject: (name) => `Reserva Confirmada — ${name}`,
    confirmTitle: '¡Su reserva está confirmada!',
    confirmGreeting: (name) => `Hola ${name}, aquí están los detalles de su reserva:`,
    cancelSubject: (name) => `Reserva Cancelada — ${name}`,
    cancelTitle: 'Reserva Cancelada',
    cancelGreeting: (name) => `Hola ${name}, su reserva ha sido cancelada.`,
    modifySubject: (name) => `Reserva Actualizada — ${name}`,
    modifyTitle: 'Reserva Actualizada',
    modifyGreeting: (name) => `Hola ${name}, su reserva ha sido actualizada. Estos son los detalles:`,
    restaurant: 'Restaurante',
    date: 'Fecha',
    time: 'Hora',
    partySize: 'Número de Personas',
    confirmationId: 'ID de Confirmación',
    specialRequests: 'Solicitudes Especiales',
    reason: 'Motivo',
    whatChanged: 'Qué Cambió',
    guest: 'persona',
    guests: 'personas',
    modifyContact: '¿Necesita hacer más cambios? Contacte directamente al restaurante.',
    cancelContact: '¿Desea reservar de nuevo? Contacte al restaurante o visite nuestra página de reservas.',
    confirmContact: '¿Necesita modificar o cancelar? Contacte directamente al restaurante.',
    dateLocale: 'es-ES',
  },
};

function getEmailStrings(language) {
  const lang = (language || 'en').replace('-', '').substring(0, 2).toLowerCase();
  return EMAIL_STRINGS[lang] || EMAIL_STRINGS.en;
}

// Escape user-provided strings before embedding in HTML to prevent injection
function he(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

// Shared Seatable email wrapper (consistent branding)
function wrapEmailHtml(bodyHtml, language = 'en') {
  const footerByLanguage = {
    en: 'Powered by Seatable - AI Restaurant Management',
    pt: 'Tecnologia Seatable - Gestão inteligente de restaurantes',
    es: 'Tecnología Seatable - Gestión inteligente de restaurantes',
  };
  const lang = String(language).split('-')[0].toLowerCase();
  return `
    <div style="font-family: 'Helvetica Neue', 'Geist', Helvetica, Arial, system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px;">
      <div style="text-align: center; margin-bottom: 32px;">
        <h1 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; font-size: 28px; color: #1C1917; margin: 0;">
          Seatable<span style="color: #9F1239;">.</span>
        </h1>
      </div>
      ${bodyHtml}
      <div style="text-align: center; margin-top: 32px; padding-top: 24px; border-top: 1px solid #E7E5E4;">
        <p style="color: #A8A29E; font-size: 12px; margin: 0;">
          ${footerByLanguage[lang] || footerByLanguage.en}
        </p>
      </div>
    </div>
  `;
}

/**
 * Send a payment receipt email
 */
async function sendPaymentReceiptEmail({ customerEmail, amount, currency, invoiceId }) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping receipt email'); return; }

  try {
    await resend.emails.send({
      from: FROM_ADDRESS,
      to: customerEmail,
      subject: 'Payment Receipt - Seatable',
      html: wrapEmailHtml(`
        <div style="background: #FAFAF9; border: 1px solid #E7E5E4; border-radius: 16px; padding: 32px; margin-bottom: 24px;">
          <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; font-size: 22px; color: #1C1917; margin: 0 0 8px 0;">Payment Received</h2>
          <p style="color: #57534E; margin: 0 0 24px 0;">Thank you for your payment.</p>
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #78716C; font-size: 14px;">Amount</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #1C1917; font-weight: 600; text-align: right;">${amount} ${currency}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; color: #78716C; font-size: 14px;">Invoice</td>
              <td style="padding: 12px 0; color: #1C1917; font-weight: 600; text-align: right; font-family: 'Geist Mono', ui-monospace, 'SF Mono', Menlo, monospace;">${invoiceId}</td>
            </tr>
          </table>
        </div>
        <p style="color: #78716C; font-size: 13px; text-align: center; margin: 0;">
          Questions about your bill? Contact us at hello@seatable.one
        </p>
      `),
    });
    logger.info('Payment receipt email sent', { email: customerEmail });
  } catch (err) {
    logger.error('Failed to send receipt email:', err.message);
  }
}

/**
 * Send a payment failure notification email
 */
async function sendPaymentFailedEmail({ customerEmail, amount, currency, invoiceId }) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping payment failed email'); return; }

  try {
    await resend.emails.send({
      from: FROM_ADDRESS,
      to: customerEmail,
      subject: 'Payment Failed - Action Required',
      html: wrapEmailHtml(`
        <div style="background: #FEF2F2; border: 1px solid #FECACA; border-radius: 16px; padding: 32px; margin-bottom: 24px;">
          <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; font-size: 22px; color: #991B1B; margin: 0 0 8px 0;">Payment Failed</h2>
          <p style="color: #57534E; margin: 0 0 24px 0;">We were unable to process your payment. Please update your payment method to avoid service interruption.</p>
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #FECACA; color: #78716C; font-size: 14px;">Amount Due</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #FECACA; color: #991B1B; font-weight: 600; text-align: right;">${amount} ${currency}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; color: #78716C; font-size: 14px;">Invoice</td>
              <td style="padding: 12px 0; color: #1C1917; font-weight: 600; text-align: right; font-family: 'Geist Mono', ui-monospace, 'SF Mono', Menlo, monospace;">${invoiceId}</td>
            </tr>
          </table>
        </div>
        <p style="color: #78716C; font-size: 13px; text-align: center; margin: 0;">
          Need help? Contact us at hello@seatable.one
        </p>
      `),
    });
    logger.info('Payment failed email sent', { email: customerEmail });
  } catch (err) {
    logger.error('Failed to send payment failed email:', err.message);
  }
}

/**
 * Send a trial ending reminder email
 */
async function sendTrialEndingEmail({ customerEmail, trialEndsAt }) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping trial ending email'); return; }

  const formattedDate = new Date(trialEndsAt).toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  try {
    await resend.emails.send({
      from: FROM_ADDRESS,
      to: customerEmail,
      subject: 'Your Seatable Trial Ends Soon',
      html: wrapEmailHtml(`
        <div style="background: #FFFBEB; border: 1px solid #FDE68A; border-radius: 16px; padding: 32px; margin-bottom: 24px;">
          <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; font-size: 22px; color: #92400E; margin: 0 0 8px 0;">Your Trial Ends Soon</h2>
          <p style="color: #57534E; margin: 0 0 16px 0;">
            Your free trial will end on <strong>${formattedDate}</strong>.
            To continue using Seatable without interruption, make sure your payment method is set up.
          </p>
          <p style="color: #57534E; margin: 0;">
            After the trial, your subscription will automatically begin based on your chosen plan.
          </p>
        </div>
        <p style="color: #78716C; font-size: 13px; text-align: center; margin: 0;">
          Questions? Contact us at hello@seatable.one
        </p>
      `),
    });
    logger.info('Trial ending email sent', { email: customerEmail });
  } catch (err) {
    logger.error('Failed to send trial ending email:', err.message);
  }
}

/**
 * Send a retention campaign email
 */
async function sendRetentionCampaignEmail({ customerEmail, customerName, message, campaignType, language }) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping retention email'); return { sent: false, reason: 'no_api_key' }; }

  const copyByLanguage = {
    en: {
      subject: { win_back: 'We Would Love to See You Again', loyalty_reward: 'Thank You for Visiting', reservation_reminder: 'Come Visit Us Again' },
      greeting: customerName ? `Hi ${he(customerName)},` : 'Hello,',
      fallback: 'A Message From Your Restaurant',
    },
    pt: {
      subject: { win_back: 'Será um prazer receber você novamente', loyalty_reward: 'Obrigado pela sua visita', reservation_reminder: 'Esperamos sua próxima visita' },
      greeting: customerName ? `Olá ${he(customerName)},` : 'Olá,',
      fallback: 'Uma mensagem do seu restaurante',
    },
    es: {
      subject: { win_back: 'Nos encantará recibirte de nuevo', loyalty_reward: 'Gracias por tu visita', reservation_reminder: 'Esperamos tu próxima visita' },
      greeting: customerName ? `Hola ${he(customerName)},` : 'Hola,',
      fallback: 'Un mensaje de tu restaurante',
    },
  };
  const lang = String(language || 'en').split('-')[0].toLowerCase();
  const copy = copyByLanguage[lang] || copyByLanguage.en;

  try {
    const { error } = await resend.emails.send({
      from: FROM_ADDRESS,
      to: customerEmail,
      subject: copy.subject[campaignType] || copy.fallback,
      html: wrapEmailHtml(`
        <div style="background: #FAFAF9; border: 1px solid #E7E5E4; border-radius: 16px; padding: 32px; margin-bottom: 24px;">
          <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; font-size: 22px; color: #1C1917; margin: 0 0 16px 0;">
            ${copy.greeting}
          </h2>
          <p style="color: #57534E; margin: 0; font-size: 15px; line-height: 1.6;">
            ${he(message)}
          </p>
        </div>
      `, lang),
    });
    if (error) {
      logger.error('Failed to send retention email:', error.message || JSON.stringify(error));
      return { sent: false, reason: error.message || 'resend_error' };
    }
    logger.info('Retention campaign email sent', { email: customerEmail });
    return { sent: true };
  } catch (err) {
    logger.error('Failed to send retention email:', err.message);
    return { sent: false, reason: err.message };
  }
}

/**
 * Send a reservation confirmation email to the customer
 */
async function sendReservationConfirmationEmail({
  customerEmail, customerName, restaurantName, reservationId,
  partySize, date, time, specialRequests, cancellationPolicy, language
}) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping confirmation email'); return; }

  const t = getEmailStrings(language);
  const formattedDate = new Date(date + 'T00:00:00').toLocaleDateString(t.dateLocale, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  try {
    await resend.emails.send({
      from: FROM_ADDRESS,
      to: customerEmail,
      subject: t.confirmSubject(restaurantName),
      html: wrapEmailHtml(`
        <div style="background: #FAFAF9; border: 1px solid #E7E5E4; border-radius: 16px; padding: 32px; margin-bottom: 24px;">
          <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; font-size: 22px; color: #1C1917; margin: 0 0 8px 0;">
            ${t.confirmTitle}
          </h2>
          <p style="color: #57534E; margin: 0 0 24px 0;">
            ${t.confirmGreeting(he(customerName))}
          </p>

          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #78716C; font-size: 14px;">${t.restaurant}</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #1C1917; font-weight: 600; text-align: right;">${he(restaurantName)}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #78716C; font-size: 14px;">${t.date}</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #1C1917; font-weight: 600; text-align: right;">${he(formattedDate)}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #78716C; font-size: 14px;">${t.time}</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #1C1917; font-weight: 600; text-align: right;">${he(time)}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #78716C; font-size: 14px;">${t.partySize}</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #1C1917; font-weight: 600; text-align: right;">${partySize} ${partySize === 1 ? t.guest : t.guests}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; color: #78716C; font-size: 14px;">${t.confirmationId}</td>
              <td style="padding: 12px 0; color: #9F1239; font-weight: 700; text-align: right; font-family: 'Geist Mono', ui-monospace, 'SF Mono', Menlo, monospace;">${he(reservationId)}</td>
            </tr>
          </table>

          ${specialRequests ? `
          <div style="margin-top: 16px; padding: 12px; background: white; border-radius: 8px; border: 1px solid #E7E5E4;">
            <p style="color: #78716C; font-size: 12px; margin: 0 0 4px 0; text-transform: uppercase; letter-spacing: 1px;">${t.specialRequests}</p>
            <p style="color: #1C1917; margin: 0; font-size: 14px;">${he(specialRequests)}</p>
          </div>
          ` : ''}
        </div>

        ${cancellationPolicy ? `
        <p style="color: #78716C; font-size: 13px; text-align: center; margin: 0 0 16px 0;">
          ${he(cancellationPolicy)}
        </p>
        ` : ''}
        <p style="color: #78716C; font-size: 13px; text-align: center; margin: 0;">
          ${t.confirmContact}
        </p>
      `),
    });
    logger.info('Reservation confirmation email sent', { email: customerEmail });
  } catch (err) {
    logger.error('Failed to send reservation confirmation email:', err.message);
  }
}

/**
 * Send a new booking alert to the restaurant owner
 */
async function sendNewBookingAlertEmail({
  ownerEmail, restaurantName, customerName, customerPhone,
  customerEmail, reservationId, partySize, date, time, specialRequests
}) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping owner alert email'); return; }

  const formattedDate = new Date(date + 'T00:00:00').toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  try {
    await resend.emails.send({
      from: FROM_ADDRESS,
      to: ownerEmail,
      subject: `New Reservation — ${customerName}, ${partySize} guests on ${formattedDate}`,
      html: wrapEmailHtml(`
        <div style="background: #FAFAF9; border: 1px solid #E7E5E4; border-radius: 16px; padding: 32px; margin-bottom: 24px;">
          <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; font-size: 22px; color: #1C1917; margin: 0 0 8px 0;">
            New Reservation
          </h2>
          <p style="color: #57534E; margin: 0 0 24px 0;">
            A new booking has been made via your online portal.
          </p>

          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #78716C; font-size: 14px;">Guest Name</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #1C1917; font-weight: 600; text-align: right;">${he(customerName)}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #78716C; font-size: 14px;">Date</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #1C1917; font-weight: 600; text-align: right;">${he(formattedDate)}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #78716C; font-size: 14px;">Time</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #1C1917; font-weight: 600; text-align: right;">${he(time)}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #78716C; font-size: 14px;">Party Size</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #1C1917; font-weight: 600; text-align: right;">${partySize} ${partySize === 1 ? 'guest' : 'guests'}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #78716C; font-size: 14px;">Phone</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #1C1917; font-weight: 600; text-align: right;">${he(customerPhone)}</td>
            </tr>
            ${customerEmail ? `
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #78716C; font-size: 14px;">Email</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #E7E5E4; color: #1C1917; font-weight: 600; text-align: right;">${he(customerEmail)}</td>
            </tr>
            ` : ''}
            <tr>
              <td style="padding: 12px 0; color: #78716C; font-size: 14px;">Confirmation ID</td>
              <td style="padding: 12px 0; color: #9F1239; font-weight: 700; text-align: right; font-family: 'Geist Mono', ui-monospace, 'SF Mono', Menlo, monospace;">${he(reservationId)}</td>
            </tr>
          </table>

          ${specialRequests ? `
          <div style="margin-top: 16px; padding: 12px; background: white; border-radius: 8px; border: 1px solid #E7E5E4;">
            <p style="color: #78716C; font-size: 12px; margin: 0 0 4px 0; text-transform: uppercase; letter-spacing: 1px;">Special Requests</p>
            <p style="color: #1C1917; margin: 0; font-size: 14px;">${he(specialRequests)}</p>
          </div>
          ` : ''}
        </div>
        <p style="color: #78716C; font-size: 13px; text-align: center; margin: 0;">
          Manage all reservations in your <a href="https://seatable.one/host-dashboard/simple" style="color: #9F1239;">Seatable dashboard</a>.
        </p>
      `),
    });
    logger.info('New booking alert sent to restaurant owner', { email: ownerEmail });
  } catch (err) {
    logger.error('Failed to send new booking alert email:', err.message);
  }
}

/**
 * Send a referral reward notification to the referrer
 */
async function sendReferralRewardEmail(to, { referrerName, refereeRestaurantName, creditAmount }) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping referral reward email'); return; }

  const displayCredit = typeof creditAmount === 'number'
    ? `R$${(creditAmount / 100).toFixed(2)}`
    : String(creditAmount);

  const plainText = [
    `Hi ${referrerName || 'there'},`,
    '',
    `Great news — ${refereeRestaurantName || 'the restaurant you referred'} just made their first payment on Seatable.`,
    '',
    `As a thank you, we've applied 1 month free (${displayCredit} credit) to your account.`,
    'The credit will automatically reduce your next invoice.',
    '',
    'Keep spreading the word — every restaurant you refer earns you another free month.',
    '',
    'Thanks for being part of Seatable.',
    '',
    'The Seatable Team',
    'hello@seatable.one',
  ].join('\n');

  try {
    await resend.emails.send({
      from: FROM_ADDRESS,
      to,
      subject: 'You earned a referral reward!',
      html: wrapEmailHtml(`
        <div style="background: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 16px; padding: 32px; margin-bottom: 24px;">
          <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; font-size: 22px; color: #14532D; margin: 0 0 8px 0;">You earned a referral reward!</h2>
          <p style="color: #57534E; margin: 0 0 16px 0;">
            Hi ${he(referrerName || 'there')},
          </p>
          <p style="color: #57534E; margin: 0 0 16px 0;">
            <strong style="color: #1C1917;">${he(refereeRestaurantName || 'The restaurant you referred')}</strong>
            just made their first payment on Seatable — which means your referral reward has been unlocked.
          </p>
          <div style="background: white; border: 1px solid #BBF7D0; border-radius: 10px; padding: 20px; margin: 20px 0; text-align: center;">
            <p style="color: #78716C; font-size: 13px; margin: 0 0 4px 0; text-transform: uppercase; letter-spacing: 1px;">Credit applied to your account</p>
            <p style="color: #14532D; font-size: 28px; font-weight: 700; margin: 0;">${he(displayCredit)}</p>
            <p style="color: #78716C; font-size: 13px; margin: 4px 0 0 0;">1 month free</p>
          </div>
          <p style="color: #57534E; margin: 0;">
            The credit will automatically be applied to your next invoice — no action needed on your part.
            Keep spreading the word; every restaurant you refer earns you another free month.
          </p>
        </div>
        <p style="color: #78716C; font-size: 13px; text-align: center; margin: 0;">
          Questions? Contact us at <a href="mailto:hello@seatable.one" style="color: #9F1239;">hello@seatable.one</a>
        </p>
      `),
      text: plainText,
    });
    logger.info('Referral reward email sent', { email: to });
  } catch (err) {
    logger.error('Failed to send referral reward email:', err.message);
  }
}

/**
 * Send a team member invitation email
 */
async function sendInviteEmail({ to, inviteUrl, role }) {
  const resend = getResendClient();
  if (!resend) {
    logger.warn('RESEND_API_KEY not set, skipping invite email');
    return { accepted: false };
  }

  const roleLabel = role.charAt(0).toUpperCase() + role.slice(1);

  try {
    const { data, error } = await resend.emails.send({
      from: FROM_ADDRESS,
      to,
      subject: `You're invited to join a restaurant team as ${roleLabel}`,
      html: wrapEmailHtml(`
        <div style="background: #FAFAF9; border: 1px solid #E7E5E4; border-radius: 16px; padding: 32px; margin-bottom: 24px;">
          <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; font-size: 22px; color: #1C1917; margin: 0 0 8px 0;">You're invited!</h2>
          <p style="color: #57534E; margin: 0 0 24px 0;">
            You've been invited to join a restaurant team on Seatable as a
            <strong style="color: #1C1917;">${he(roleLabel)}</strong>.
            Click the button below to accept your invitation.
          </p>
          <div style="text-align: center; margin: 24px 0;">
            <a href="${inviteUrl}"
               style="display:inline-block;padding:14px 28px;background:#9F1239;color:white;border-radius:10px;text-decoration:none;font-weight:600;font-size:15px;">
              Accept Invitation
            </a>
          </div>
          <p style="color: #A8A29E; font-size: 12px; text-align: center; margin: 0;">
            This invitation expires in 7 days. If you weren't expecting this email, you can safely ignore it.
          </p>
        </div>
      `),
    });
    if (error || !data?.id) {
      logger.error('Invite email was not accepted by provider:', error?.message || 'missing email id');
      return { accepted: false };
    }
    logger.info('Invite email sent', { email: to });
    return { accepted: true };
  } catch (err) {
    logger.error('Failed to send invite email:', err.message);
    return { accepted: false };
  }
}

/**
 * Send a reservation cancellation email to the customer
 */
async function sendReservationCancellationEmail({
  customerEmail, customerName, restaurantName, reservationId,
  partySize, date, time, reason, language
}) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping cancellation email'); return; }

  const t = getEmailStrings(language);
  const formattedDate = new Date(date + 'T00:00:00').toLocaleDateString(t.dateLocale, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  try {
    await resend.emails.send({
      from: FROM_ADDRESS,
      to: customerEmail,
      subject: t.cancelSubject(restaurantName),
      html: wrapEmailHtml(`
        <div style="background: #FEF2F2; border: 1px solid #FECACA; border-radius: 16px; padding: 32px; margin-bottom: 24px;">
          <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; font-size: 22px; color: #991B1B; margin: 0 0 8px 0;">
            ${t.cancelTitle}
          </h2>
          <p style="color: #57534E; margin: 0 0 24px 0;">
            ${t.cancelGreeting(he(customerName))}
          </p>

          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #FECACA; color: #78716C; font-size: 14px;">${t.restaurant}</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #FECACA; color: #1C1917; font-weight: 600; text-align: right;">${he(restaurantName)}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #FECACA; color: #78716C; font-size: 14px;">${t.date}</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #FECACA; color: #1C1917; font-weight: 600; text-align: right;">${he(formattedDate)}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #FECACA; color: #78716C; font-size: 14px;">${t.time}</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #FECACA; color: #1C1917; font-weight: 600; text-align: right;">${he(time)}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #FECACA; color: #78716C; font-size: 14px;">${t.partySize}</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #FECACA; color: #1C1917; font-weight: 600; text-align: right;">${partySize} ${partySize === 1 ? t.guest : t.guests}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; color: #78716C; font-size: 14px;">${t.confirmationId}</td>
              <td style="padding: 12px 0; color: #9F1239; font-weight: 700; text-align: right; font-family: 'Geist Mono', ui-monospace, 'SF Mono', Menlo, monospace;">${he(reservationId)}</td>
            </tr>
          </table>

          ${reason ? `
          <div style="margin-top: 16px; padding: 12px; background: white; border-radius: 8px; border: 1px solid #FECACA;">
            <p style="color: #78716C; font-size: 12px; margin: 0 0 4px 0; text-transform: uppercase; letter-spacing: 1px;">${t.reason}</p>
            <p style="color: #1C1917; margin: 0; font-size: 14px;">${he(reason)}</p>
          </div>
          ` : ''}
        </div>
        <p style="color: #78716C; font-size: 13px; text-align: center; margin: 0;">
          ${t.cancelContact}
        </p>
      `),
    });
    logger.info('Reservation cancellation email sent', { email: customerEmail });
  } catch (err) {
    logger.error('Failed to send reservation cancellation email:', err.message);
  }
}

/**
 * Send a reservation modification email to the customer
 */
async function sendReservationModificationEmail({
  customerEmail, customerName, restaurantName, reservationId,
  partySize, date, time, changes, language
}) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping modification email'); return; }

  const t = getEmailStrings(language);
  const formattedDate = new Date(date + 'T00:00:00').toLocaleDateString(t.dateLocale, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  const changeLines = (changes || []).map(c => `<li style="color: #57534E; margin-bottom: 4px;">${he(c)}</li>`).join('');

  try {
    await resend.emails.send({
      from: FROM_ADDRESS,
      to: customerEmail,
      subject: t.modifySubject(restaurantName),
      html: wrapEmailHtml(`
        <div style="background: #FFFBEB; border: 1px solid #FDE68A; border-radius: 16px; padding: 32px; margin-bottom: 24px;">
          <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; font-size: 22px; color: #92400E; margin: 0 0 8px 0;">
            ${t.modifyTitle}
          </h2>
          <p style="color: #57534E; margin: 0 0 24px 0;">
            ${t.modifyGreeting(he(customerName))}
          </p>

          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #FDE68A; color: #78716C; font-size: 14px;">${t.restaurant}</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #FDE68A; color: #1C1917; font-weight: 600; text-align: right;">${he(restaurantName)}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #FDE68A; color: #78716C; font-size: 14px;">${t.date}</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #FDE68A; color: #1C1917; font-weight: 600; text-align: right;">${he(formattedDate)}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #FDE68A; color: #78716C; font-size: 14px;">${t.time}</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #FDE68A; color: #1C1917; font-weight: 600; text-align: right;">${he(time)}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; border-bottom: 1px solid #FDE68A; color: #78716C; font-size: 14px;">${t.partySize}</td>
              <td style="padding: 12px 0; border-bottom: 1px solid #FDE68A; color: #1C1917; font-weight: 600; text-align: right;">${partySize} ${partySize === 1 ? t.guest : t.guests}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0; color: #78716C; font-size: 14px;">${t.confirmationId}</td>
              <td style="padding: 12px 0; color: #9F1239; font-weight: 700; text-align: right; font-family: 'Geist Mono', ui-monospace, 'SF Mono', Menlo, monospace;">${he(reservationId)}</td>
            </tr>
          </table>

          ${changeLines ? `
          <div style="margin-top: 16px; padding: 12px; background: white; border-radius: 8px; border: 1px solid #FDE68A;">
            <p style="color: #78716C; font-size: 12px; margin: 0 0 4px 0; text-transform: uppercase; letter-spacing: 1px;">${t.whatChanged}</p>
            <ul style="margin: 0; padding-left: 18px; font-size: 14px;">${changeLines}</ul>
          </div>
          ` : ''}
        </div>
        <p style="color: #78716C; font-size: 13px; text-align: center; margin: 0;">
          ${t.modifyContact}
        </p>
      `),
    });
    logger.info('Reservation modification email sent', { email: customerEmail });
  } catch (err) {
    logger.error('Failed to send reservation modification email:', err.message);
  }
}

/**
 * Racha: avisa o dono quando o recebedor (Pagar.me) muda de status no KYC —
 * aprovado (active) ou recusado. Disparado pelo /api/racha-notify (o Racha
 * detecta a virada; a Olímpia entrega). Fire-and-forget: loga e devolve bool.
 */
async function sendRachaRecipientStatusEmail({ ownerEmail, venueName, status, reason }) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping racha recipient email'); return false; }
  if (!ownerEmail) return false;
  const nome = venueName || 'seu restaurante';
  const aprovado = status === 'active';
  const subject = aprovado ? `Recebimento aprovado — ${nome}` : `Recebimento não aprovado — ${nome}`;
  const body = aprovado
    ? `
      <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; color:#1C1917;">Seu recebimento foi aprovado ✅</h2>
      <p style="color:#44403C; font-size:16px; line-height:1.6;">
        O cadastro de recebimento do <strong>${he(nome)}</strong> foi aprovado no Racha.
        A partir de agora, cada conta paga pelas mesas cai <strong>direto na sua conta</strong>,
        com o repasse automático. É só começar a usar os QRs.
      </p>`
    : `
      <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; color:#1C1917;">Recebimento não aprovado</h2>
      <p style="color:#44403C; font-size:16px; line-height:1.6;">
        O cadastro de recebimento do <strong>${he(nome)}</strong> não foi aprovado pelo Pagar.me.${reason ? ` Motivo: ${he(String(reason))}.` : ''}
        Confira os dados bancários — o titular da conta tem que bater com o CNPJ/CPF informado —
        e reenvie no painel. Qualquer dúvida, é só responder aqui.
      </p>`;
  try {
    // O SDK do Resend NÃO lança em erro de API — devolve { data, error }. Sem
    // checar o error, "enviado" viraria mentira (falso positivo). Checa e propaga.
    const { data, error } = await resend.emails.send({ from: FROM_ADDRESS, to: ownerEmail, subject, html: wrapEmailHtml(body) });
    if (error) {
      logger.error('Resend recusou o e-mail do recebedor', { error: error.message || error.name || String(error) });
      throw new Error(`resend: ${error.message || error.name || 'erro desconhecido'}`);
    }
    logger.info('Racha recipient status email sent', { status, id: data && data.id });
    return true;
  } catch (err) {
    logger.error('Failed to send racha recipient email', { error: err.message });
    throw err; // deixa o endpoint reportar 'failed:<motivo>' — nunca mascara como enviado
  }
}

/**
 * Prospecting founder digest: the daily "close these leads" e-mail. The compose
 * layer (prospecting/founder-digest.js) already built subject + full HTML, so
 * this is a thin sender. Checks Resend's { error } (the SDK does NOT throw) and
 * throws on failure so the cron reports a real failure instead of a false "sent".
 */
async function sendProspectDigestEmail({ to, subject, html, text }) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping founder digest email'); return false; }
  if (!to) { logger.warn('no founder e-mail configured, skipping digest'); return false; }
  try {
    const { data, error } = await resend.emails.send({
      from: FROM_ADDRESS, to, subject, html: wrapEmailHtml(html), ...(text ? { text } : {}),
    });
    if (error) {
      logger.error('Resend rejected the founder digest', { error: error.message || error.name || String(error) });
      throw new Error(`resend: ${error.message || error.name || 'erro desconhecido'}`);
    }
    logger.info('Founder digest email sent', { id: data && data.id });
    return true;
  } catch (err) {
    logger.error('Failed to send founder digest email', { error: err.message });
    throw err;
  }
}

/**
 * Prospecting: a proposta do fundador para o e-mail que o porteiro entregou.
 *
 * Sender fino — o compositor (prospecting/founder-email.js) já montou assunto,
 * texto e HTML, e já passou pelo claim-linter. Aqui só sai.
 *
 * `replyTo` é o e-mail do fundador, não o FROM_ADDRESS: a resposta do prospect
 * precisa cair na caixa dele, não num endereço transacional que ninguém lê.
 * Esse era metade do buraco do caso Bario (a proposta que nunca saiu).
 *
 * Como o digest, checa o `{ error }` do Resend (o SDK NÃO estoura) e propaga a
 * falha, para o cron reportar erro real em vez de um "enviado" falso.
 */
async function sendProspectProposalEmail({ to, subject, html, text, replyTo, from }) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping prospect proposal email'); return false; }
  if (!to) { logger.warn('no prospect e-mail, skipping proposal'); return false; }
  // NÃO usa FROM_ADDRESS: aquele é 'Seatable <bookings@seatable.one>', e esta
  // proposta é do RACHA, assinada "Fundador · Racha". Sair com o nome da outra
  // marca no remetente confunde o destinatário, mistura as marcas (proibido sem
  // aprovação) e, num contato frio, lê como phishing. Mesmo domínio verificado,
  // nome certo.
  const remetente = from || process.env.RACHA_EMAIL_FROM || 'Racha <racha@seatable.one>';
  try {
    const { data, error } = await resend.emails.send({
      from: remetente,
      to,
      subject,
      html: wrapEmailHtml(html),
      ...(text ? { text } : {}),
      ...(replyTo ? { replyTo } : {}),
    });
    if (error) {
      logger.error('Resend rejected the prospect proposal', { error: error.message || error.name || String(error) });
      throw new Error(`resend: ${error.message || error.name || 'erro desconhecido'}`);
    }
    logger.info('Prospect proposal email sent', { id: data && data.id });
    return true;
  } catch (err) {
    logger.error('Failed to send prospect proposal email', { error: err.message });
    throw err;
  }
}

const MANAGER_FALLBACK_STRINGS = {
  pt: {
    kinds: { morning: 'Seu briefing da manhã', end_of_day: 'Seu resumo do dia', analytics: 'Seu relatório de análises', weekly_report: 'Seu relatório da semana' },
    other: 'Aviso do seu restaurante',
    windowClosed: 'O WhatsApp não entregou esta mensagem porque faz mais de 24 horas que você não escreve para a Seatable. Para receber a próxima por lá, responda a qualquer mensagem nossa no WhatsApp.',
    failed: 'O WhatsApp não entregou esta mensagem, então enviamos por aqui.',
  },
  es: {
    kinds: { morning: 'Tu informe de la mañana', end_of_day: 'Tu resumen del día', analytics: 'Tu informe de analíticas', weekly_report: 'Tu informe de la semana' },
    other: 'Aviso de tu restaurante',
    windowClosed: 'WhatsApp no entregó este mensaje porque hace más de 24 horas que no escribes a Seatable. Para recibir el próximo por ahí, responde a cualquier mensaje nuestro en WhatsApp.',
    failed: 'WhatsApp no entregó este mensaje, así que te lo enviamos por aquí.',
  },
  en: {
    kinds: { morning: 'Your morning briefing', end_of_day: 'Your end-of-day summary', analytics: 'Your analytics report', weekly_report: 'Your weekly report' },
    other: 'Alert from your restaurant',
    windowClosed: 'WhatsApp did not deliver this message because you have not written to Seatable in the last 24 hours. To get the next one there, reply to any of our WhatsApp messages.',
    failed: 'WhatsApp did not deliver this message, so we are sending it here.',
  },
};

/** Mensagem ao gerente que o WhatsApp não entregou. O Resend devolve { error } sem estourar. */
async function sendManagerFallbackEmail({ to, restaurantName, language, kind, body, windowClosed, messageId }) {
  const resend = getResendClient();
  if (!resend) { logger.warn('RESEND_API_KEY not set, skipping manager fallback email'); return false; }
  if (!to || !body) return false;

  const lang = String(language || 'pt').split('-')[0].toLowerCase();
  const t = MANAGER_FALLBACK_STRINGS[lang] || MANAGER_FALLBACK_STRINGS.pt;
  const title = t.kinds[kind] || t.other;
  const plain = String(body).replace(/\*\*?([^*\n]+)\*\*?/g, '$1');
  const { error } = await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: restaurantName ? `${title} — ${restaurantName}` : title,
    text: `${plain}\n\n${windowClosed ? t.windowClosed : t.failed}`,
    // Volta no webhook da Resend se o e-mail não chegar (applyManagerEmailFailure).
    ...(messageId && { tags: [{ name: 'manager_message', value: messageId }] }),
    html: wrapEmailHtml(`
      <h2 style="font-family: 'Coconat', 'Iowan Old Style', Georgia, 'Times New Roman', serif; font-weight: 400; letter-spacing: -0.02em; font-size: 22px; color: #1C1917; margin: 0 0 16px 0;">${title}</h2>
      <p style="color: #44403C; font-size: 15px; line-height: 1.6; margin: 0 0 24px 0;">${he(plain).replace(/\n/g, '<br>')}</p>
      <p style="color: #78716C; font-size: 13px; line-height: 1.5; margin: 0;">${windowClosed ? t.windowClosed : t.failed}</p>
    `, lang),
  });
  if (error) {
    logger.error('Resend rejected the manager fallback email', { error: error.message || error.name });
    return false;
  }
  return true;
}

module.exports = {
  sendManagerFallbackEmail,
  sendProspectProposalEmail,
  sendPaymentReceiptEmail,
  sendPaymentFailedEmail,
  sendTrialEndingEmail,
  sendRetentionCampaignEmail,
  sendReservationConfirmationEmail,
  sendNewBookingAlertEmail,
  sendReservationCancellationEmail,
  sendReservationModificationEmail,
  sendInviteEmail,
  sendReferralRewardEmail,
  sendRachaRecipientStatusEmail,
  sendProspectDigestEmail,
  wrapEmailHtml,
};
