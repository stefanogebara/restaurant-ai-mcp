'use strict';

// A guest's phone number or name must not reach the logs whole. The secure
// logger masks a value by the NAME of its key and leaves the message text as
// written, so the two ways a number leaked were: written into the text with
// ${...}, or passed under a key the logger did not know (customerPhone,
// sender_phone, from). Found in the audit of 28/12/2026.

const fs = require('fs');
const path = require('path');
const { isSensitiveKey, sanitizeForLogging } = require('../_lib/secure-logger');

const ROOT = path.join(__dirname, '..');
function sourceFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

// What may not be written into a log's text: a phone, a recipient or sender,
// a guest's name. An id, a yes/no match, or a value cut by hand is allowed.
const PERSONAL = /phone|email|customer_?name|callednumber|^(to|from|sender|recipient)$/i;
const HARMLESS = /id\b|Id\b|match|\.slice\(|\.length\b|maskValue\(|emailErr/i;
const LOG_CALL = /\b(logger|log)\.(info|warn|error|debug)\(/;

test('no log line writes a phone number or a guest name into its text', () => {
  const found = [];
  for (const file of sourceFiles(ROOT)) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
      if (!LOG_CALL.test(line)) return;
      for (const [, expression] of line.matchAll(/\$\{([^}]*)\}/g)) {
        if (PERSONAL.test(expression.trim()) && !HARMLESS.test(expression)) {
          found.push(`${path.relative(ROOT, file)}:${index + 1}  \${${expression}}`);
        }
      }
    });
  }
  expect(found).toEqual([]);
});

test('no log line passes a phone under the key "from" or "to"', () => {
  const found = [];
  for (const file of sourceFiles(ROOT)) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
      if (LOG_CALL.test(line) && /[{,]\s*(from|to)\s*[:,}]/.test(line.replace(/\$\{[^}]*\}/g, ''))) {
        found.push(`${path.relative(ROOT, file)}:${index + 1}`);
      }
    });
  }
  expect(found).toEqual([]);
});

// logger.info('Sent to:', customerEmail): a bare value after the text is not
// under any key, so the logger cannot mask it.
test('no log line passes an email or a phone as a bare value after its text', () => {
  const found = [];
  for (const file of sourceFiles(ROOT)) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
      const bare = line.match(/\b(?:logger|log)\.(?:info|warn|error|debug)\([^{]*,\s*([\w.?]+)\);\s*$/);
      if (bare && /email|phone|^to$|^from$/i.test(bare[1]) && !/err|\.message$/i.test(bare[1])) {
        found.push(`${path.relative(ROOT, file)}:${index + 1}  ${bare[1]}`);
      }
    });
  }
  expect(found).toEqual([]);
});

describe('the secure logger masks an email under any of the key names in use', () => {
  test.each(['email', 'customer_email', 'customerEmail', 'contactEmail', 'ownerEmail'])('%s', key => {
    expect(isSensitiveKey(key)).toBe(true);
    expect(JSON.stringify(sanitizeForLogging({ [key]: 'guest.person@example.com' }))).not.toContain('guest.person');
  });
});

describe('the secure logger masks a phone under any of the key names in use', () => {
  test.each(['phone', 'customer_phone', 'customerPhone', 'sender_phone', 'senderPhone', 'normalizedPhone',
    'formattedPhone', 'phoneNumber', 'phone_number', 'whatsapp_phone', 'to_phone', 'calledNumber'])('%s', key => {
    expect(isSensitiveKey(key)).toBe(true);
    expect(JSON.stringify(sanitizeForLogging({ [key]: '+5511987654321' }))).not.toContain('5511987654321');
  });

  test.each(['phone_number_id', 'phoneNumberId', 'whatsapp_phone_number_id', 'phoneMatch'])(
    '%s is an id or a flag and stays readable', key => {
      expect(isSensitiveKey(key)).toBe(false);
    });
});

// Meta's message id (wamid) holds the recipient's phone number in base64, so
// the whole id in a log is the phone number for anyone who decodes it. The
// last characters are the unique part and are enough to trace a message.
describe('a WhatsApp message id never reaches the log whole', () => {
  const PHONE_DIGITS = '12025550123';
  const WAMID = `wamid.${Buffer.from(`\x1c\x18\x0b${PHONE_DIGITS}\x15\x02\x00\x11\x18\x126C28C96DA1169CCD79\x00`, 'latin1').toString('base64')}`;
  const leaks = value => {
    const text = JSON.stringify(value);
    return text.includes(WAMID) || (text.match(/[A-Za-z0-9+/=]{12,}/g) || [])
      .some(part => Buffer.from(part, 'base64').toString('latin1').includes(PHONE_DIGITS));
  };

  test('the sample id really holds the phone number', () => {
    expect(leaks({ id: WAMID })).toBe(true);
  });

  test.each([
    ['under any key', { msgId: WAMID }],
    ['nested in a provider answer', { data: { messages: [{ id: WAMID }] } }],
    ['in a list', { ids: [WAMID] }],
    ['as a bare value', WAMID],
  ])('%s', (_name, value) => {
    const written = sanitizeForLogging(value);
    expect(leaks(written)).toBe(false);
    expect(JSON.stringify(written)).toContain(WAMID.slice(-8));
  });

  test('no log line writes a message id into its text without cutting it', () => {
    const found = [];
    for (const file of sourceFiles(ROOT)) {
      fs.readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
        if (!LOG_CALL.test(line)) return;
        for (const [, expression] of line.matchAll(/\$\{([^}]*)\}/g)) {
          if (/messages\??\.?\[0\]|messageId|msgId|wamid/i.test(expression) && !/\.slice\(|shortMessageId\(/.test(expression)) {
            found.push(`${path.relative(ROOT, file)}:${index + 1}`);
          }
        }
      });
    }
    expect(found).toEqual([]);
  });
});
