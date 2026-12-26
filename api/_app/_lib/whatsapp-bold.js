'use strict';

/**
 * The model sometimes writes Markdown bold (`**text**`). WhatsApp's bold is one
 * asterisk on each side, so people saw the raw marks. Same words, one asterisk.
 */
function whatsappBold(text) {
  if (typeof text !== 'string') return text;
  return text.replace(/\*\*([^*\n]+?)\*\*/g, '*$1*');
}

module.exports = { whatsappBold };
