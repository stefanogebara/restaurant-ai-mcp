/**
 * Private, period-bound PDF reports, drawn in this process.
 * No operational data ever leaves for an external renderer.
 */
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const { supabaseAdmin } = require('../_lib/supabase');
const { sendWhatsAppDocumentMessage } = require('../_lib/whatsapp-sender');
const { deliverToManager } = require('./managerMessageDelivery');
const { createSecureLogger } = require('../_lib/secure-logger');
const { validTimeZone, shiftDate, resolveReportRange, servicesInLocalRange } = require('../_lib/report-period');

const logger = createSecureLogger('PdfReportService');
const STORAGE_BUCKET = 'restaurant-reports';
const REPORTS_PAGE = 'https://seatable.one/host-dashboard/insights?tab=reports';

const COPY = {
  'pt-BR': {
    title: 'Relatório do período', reservations: 'Reservas', covers: 'Pessoas atendidas',
    noShows: 'Não compareceram', cancellations: 'Cancelamentos', revenue: 'Receita registrada',
    noRevenue: 'Sem contas registradas', currencyUnknown: 'moeda não confirmada', day: 'Dia', count: 'Reservas',
    empty: 'Não houve reservas nem serviços concluídos neste período.',
    note: 'Pessoas atendidas e receita vêm de serviços concluídos. Reservas não são faturamento.',
    generated: 'Gerado em', caption: 'Seu relatório', online: 'Veja o relatório completo em',
  },
  es: {
    title: 'Informe del período', reservations: 'Reservas', covers: 'Comensales atendidos',
    noShows: 'No se presentaron', cancellations: 'Cancelaciones', revenue: 'Ingresos registrados',
    noRevenue: 'Sin cuentas registradas', currencyUnknown: 'moneda sin confirmar', day: 'Día', count: 'Reservas',
    empty: 'No hubo reservas ni servicios completados en este período.',
    note: 'Los comensales e ingresos provienen de servicios completados. Las reservas no son ingresos.',
    generated: 'Generado el', caption: 'Tu informe', online: 'Consulta el informe completo en',
  },
  en: {
    title: 'Period report', reservations: 'Reservations', covers: 'Guests served',
    noShows: 'No-shows', cancellations: 'Cancellations', revenue: 'Recorded revenue',
    noRevenue: 'No bills recorded', currencyUnknown: 'currency unconfirmed', day: 'Day', count: 'Reservations',
    empty: 'There were no reservations or completed services in this period.',
    note: 'Guests served and revenue come from completed services. Reservations are not revenue.',
    generated: 'Generated on', caption: 'Your report', online: 'See the full report at',
  },
};

function localeFor(language) {
  const normalized = String(language || '').toLowerCase();
  return normalized.startsWith('pt') ? 'pt-BR' : normalized.startsWith('es') ? 'es' : 'en';
}

async function fetchReportData(restaurantId, requestedRange) {
  const { data: config, error: configError } = await supabaseAdmin
    .schema('restaurant').from('restaurant_config')
    .select('restaurant_name, country, timezone')
    .eq('id', restaurantId).maybeSingle();
  if (configError || !config) throw new Error('Restaurant configuration unavailable');

  const timeZone = validTimeZone(config.timezone || 'UTC');
  const range = resolveReportRange(requestedRange, timeZone);
  // Fetch a one-day margin around timestamped services, then filter in the
  // restaurant's local calendar. A raw UTC midnight filter loses edge visits.
  const [reservationsResult, servicesResult] = await Promise.all([
    supabaseAdmin.from('reservations')
      .select('date, party_size, status')
      .eq('restaurant_id', restaurantId).gte('date', range.start).lte('date', range.end),
    supabaseAdmin.from('service_records')
      .select('seated_at, party_size, total_bill, status')
      .eq('restaurant_id', restaurantId)
      .gte('seated_at', `${shiftDate(range.start, -1)}T00:00:00Z`)
      .lt('seated_at', `${shiftDate(range.end, 2)}T00:00:00Z`)
      .eq('status', 'completed'),
  ]);
  if (reservationsResult.error || servicesResult.error) {
    throw new Error('Report data unavailable');
  }

  const services = servicesInLocalRange(servicesResult.data, range, timeZone);
  return { config, range, reservations: reservationsResult.data || [], services, timeZone };
}

function buildStats(reservations, services) {
  const status = row => String(row.status || '').toLowerCase().replace('-', '_');
  const bills = services.filter(row => row.total_bill != null)
    .map(row => Number(row.total_bill)).filter(value => Number.isFinite(value) && value >= 0);
  return {
    reservations: reservations.length,
    covers: services.reduce((sum, row) => sum + (Number(row.party_size) || 0), 0),
    noShows: reservations.filter(row => status(row) === 'no_show').length,
    cancellations: reservations.filter(row => status(row) === 'cancelled').length,
    revenue: bills.reduce((sum, value) => sum + value, 0),
    hasBills: bills.length > 0,
  };
}

function currencyFor(country) {
  if (!country) return null;
  const normalized = String(country).trim().toLowerCase();
  if (['br', 'brazil', 'brasil'].includes(normalized)) return 'BRL';
  if (['us', 'usa', 'ca', 'united states', 'united states of america', 'canada'].includes(normalized)) return 'USD';
  if (['es', 'it', 'fr', 'de', 'pt', 'at', 'be', 'cy', 'ee', 'fi', 'gr', 'ie', 'lt', 'lu', 'lv', 'mt', 'nl', 'si', 'sk', 'hr',
    'spain', 'españa', 'espana', 'italy', 'italia', 'france', 'germany', 'deutschland', 'portugal', 'austria',
    'österreich', 'belgium', 'cyprus', 'estonia', 'finland', 'greece', 'ireland', 'lithuania', 'luxembourg',
    'latvia', 'malta', 'netherlands', 'nederland', 'slovenia', 'slovakia', 'croatia'].includes(normalized)) return 'EUR';
  return null;
}

/** Everything the report says, already formatted; the PDF and the text share it. */
async function buildReport(restaurantId, language = 'pt-BR', requestedRange) {
  const { config, range, reservations, services, timeZone } = await fetchReportData(restaurantId, requestedRange);
  const locale = localeFor(language);
  const copy = COPY[locale];
  const formatDate = iso => new Intl.DateTimeFormat(locale, {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${iso}T12:00:00Z`));
  const stats = buildStats(reservations, services);
  const currency = currencyFor(config.country);
  const money = currency ? new Intl.NumberFormat(locale, { style: 'currency', currency }) : null;
  const revenue = !stats.hasBills ? copy.noRevenue : money
    ? money.format(stats.revenue)
    : `${new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(stats.revenue)} (${copy.currencyUnknown})`;
  const counts = new Map();
  for (const row of reservations) counts.set(row.date, (counts.get(row.date) || 0) + 1);
  const days = [];
  for (let date = range.start; date <= range.end; date = shiftDate(date, 1)) {
    days.push([formatDate(date), String(counts.get(date) || 0)]);
  }
  return {
    copy,
    name: config.restaurant_name || 'Seatable',
    period: `${formatDate(range.start)} – ${formatDate(range.end)}`,
    metrics: [
      [copy.reservations, String(stats.reservations)],
      [copy.covers, String(stats.covers)],
      [copy.noShows, String(stats.noShows)],
      [copy.cancellations, String(stats.cancellations)],
      [copy.revenue, revenue],
    ],
    empty: stats.reservations === 0 && services.length === 0,
    days,
    generated: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone }).format(new Date()),
  };
}

/** The same numbers as text, for when WhatsApp will not take the document. */
function reportText({ copy, name, period, metrics, empty }) {
  return [
    `*${copy.title}: ${name}*`, period, '',
    ...metrics.map(([label, value]) => `• ${label}: ${value}`),
    '', ...(empty ? [copy.empty] : []), `${copy.online} ${REPORTS_PAGE}`,
  ].join('\n');
}

const PAGE = { width: 595, height: 842, margin: 51 };
const INK = rgb(0.16, 0.14, 0.13);
const MUTED = rgb(0.44, 0.42, 0.40);
const RULE = rgb(0.86, 0.84, 0.82);
const CANVAS = rgb(0.98, 0.98, 0.976);

async function drawReport(report) {
  const { copy, name, period, metrics, empty, days, generated } = report;
  const pdf = await PDFDocument.create();
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const drawable = new Set(sans.getCharacterSet());
  // The built-in fonts throw on characters they lack, such as an emoji in a name.
  const clean = value => [...String(value).replace(/\s/g, ' ')]
    .filter(char => drawable.has(char.codePointAt(0))).join('');
  const right = PAGE.width - PAGE.margin;
  const width = right - PAGE.margin;
  let page;
  let y;

  const newPage = () => {
    page = pdf.addPage([PAGE.width, PAGE.height]);
    page.drawRectangle({ x: 0, y: 0, width: PAGE.width, height: PAGE.height, color: CANVAS });
    y = PAGE.height - PAGE.margin;
  };
  const text = (value, { x = PAGE.margin, size = 11, font = sans, color = INK, maxWidth = width } = {}) => {
    const lines = [];
    for (const word of clean(value).split(' ')) {
      const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && font.widthOfTextAtSize(joined, size) <= maxWidth) lines[lines.length - 1] = joined;
      else lines.push(word);
    }
    lines.forEach((line, i) => page.drawText(line, { x, y: y - size - i * size * 1.4, size, font, color }));
    return lines.length * size * 1.4;
  };
  const rule = (x = PAGE.margin, end = right) =>
    page.drawLine({ start: { x, y }, end: { x: end, y }, thickness: 0.75, color: RULE });

  newPage();
  pdf.setTitle(clean(`${copy.title} — ${name}`));
  y -= text('seatable.', { size: 15, font: serif }) + 4;
  y -= text(copy.title, { size: 26, font: serif }) + 2;
  y -= text(`${name} · ${period}`, { color: MUTED }) + 12;
  rule();
  y -= 20;

  const column = (width - 20) / 2;
  for (let i = 0; i < metrics.length; i += 2) {
    const heights = metrics.slice(i, i + 2).map(([label, value], side) => {
      const x = PAGE.margin + side * (column + 20);
      const top = y;
      rule(x, x + column);
      y -= 9;
      y -= text(label, { x, size: 10, color: MUTED, maxWidth: column }) + 2;
      y -= text(value, { x, size: 21, font: serif, maxWidth: column });
      const used = top - y;
      y = top;
      return used;
    });
    y -= Math.max(...heights) + 12;
  }
  y -= text(copy.note, { color: MUTED, size: 10 }) + 6;
  if (empty) y -= text(copy.empty) + 6;
  y -= 14;

  const tableHead = () => {
    text(copy.day, { size: 9, color: MUTED });
    text(copy.count, { x: PAGE.margin + column, size: 9, color: MUTED });
    y -= 18;
    rule();
  };
  tableHead();
  for (const [day, count] of days) {
    if (y < PAGE.margin + 50) { newPage(); tableHead(); }
    y -= 5;
    text(day, { size: 10 });
    text(count, { x: PAGE.margin + column, size: 10 });
    y -= 17;
    rule();
  }
  y -= 12;
  text(`${copy.generated} ${generated} · seatable.one`, { size: 9, color: MUTED });
  return Buffer.from(await pdf.save());
}

async function generateWeeklyReportPDF(restaurantId, language = 'pt-BR', range) {
  return drawReport(await buildReport(restaurantId, language, range));
}

async function uploadReportToStorage(buffer, restaurantId, range = {}) {
  const date = new Date().toISOString().slice(0, 10);
  const suffix = range.start_date && range.end_date ? `${range.start_date}-${range.end_date}` : date;
  const filename = `${restaurantId}/period-${suffix}.pdf`;
  const { error: uploadError } = await supabaseAdmin.storage.from(STORAGE_BUCKET)
    .upload(filename, Buffer.from(buffer), { contentType: 'application/pdf', upsert: true });
  if (uploadError) throw new Error('Report upload failed');
  const { data, error: urlError } = await supabaseAdmin.storage.from(STORAGE_BUCKET)
    .createSignedUrl(filename, 86400);
  if (urlError || !data?.signedUrl) throw new Error('Report URL unavailable');
  return data.signedUrl;
}

async function sendWeeklyReportViaWhatsApp(restaurantId, phone, language = 'pt-BR', range, sendOptions = {}) {
  try {
    const pdf = await generateWeeklyReportPDF(restaurantId, language, range);
    const url = await uploadReportToStorage(pdf, restaurantId, range);
    const copy = COPY[localeFor(language)];
    const label = range?.start_date && range?.end_date
      ? `${range.start_date} – ${range.end_date}`
      : new Intl.DateTimeFormat(localeFor(language), { dateStyle: 'medium' }).format(new Date());
    // The webhook reserves its send intent at this exact boundary. Renderer
    // failures remain retryable; an accepted Meta document cannot be resent.
    if (sendOptions.beforeSend) await sendOptions.beforeSend();
    const result = await sendWhatsAppDocumentMessage(phone, url, `${copy.caption} — ${label}`, 'seatable-report.pdf', sendOptions);
    if (!result?.success) return { success: false, error: result?.error || 'WhatsApp delivery failed',
      code: result?.code, definitiveFailure: result?.definitiveFailure === true };
    return { success: true, url, messageId: result.messageId };
  } catch (error) {
    logger.error('Report WhatsApp delivery failed', { restaurantId, error: error.message });
    return { success: false, error: error.message };
  }
}

/**
 * Report we start ourselves (cron, dashboard button). The manager may not have
 * written in 24 h, so it follows the delivery ladder: document, then the text
 * through the approved template, then e-mail.
 */
async function deliverWeeklyReport(restaurantId, phone, language = 'pt-BR', range) {
  let body;
  try {
    body = reportText(await buildReport(restaurantId, language, range));
  } catch (error) {
    logger.error('Report could not be built', { restaurantId, error: error.message });
    return { success: false, emailed: false, error: error.message };
  }
  return deliverToManager({
    restaurantId,
    kind: 'weekly_report',
    body,
    send: options => sendWeeklyReportViaWhatsApp(restaurantId, phone, language, range, options),
  });
}

module.exports = {
  resolveReportRange, buildReport, reportText, drawReport, generateWeeklyReportPDF,
  uploadReportToStorage, sendWeeklyReportViaWhatsApp, deliverWeeklyReport,
};
