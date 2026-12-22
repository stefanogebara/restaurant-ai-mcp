'use strict';

// One definition of "same phone" for the WhatsApp delivery code and the
// test-mode send guard. Meta can return the legacy eight-digit subscriber ID
// for Brazilian mobiles, so the ninth digit is dropped.
const normalizePhone = value => {
  const digits = String(value || '').replace(/\D/g, '');
  return /^55[1-9][0-9]9[0-9]{8}$/.test(digits)
    ? digits.slice(0, 4) + digits.slice(5) : digits;
};

// The digits under which one phone may reach us: a Brazilian mobile with and
// without the ninth digit, any other number only as it is.
const phoneForms = value => {
  const digits = String(value || '').replace(/\D/g, '');
  const withNinth = /^55[1-9][0-9][0-9]{8}$/.test(digits) ? `${digits.slice(0, 4)}9${digits.slice(4)}` : digits;
  return [...new Set([digits, normalizePhone(digits), withNinth])];
};

module.exports = { normalizePhone, phoneForms };
