'use strict';
/**
 * Redaction before any text reaches the LLM (and, with QX_SEND_REDACTED_TEXT=true,
 * before text-entry answers reach Qualtrics). CLAUDE.md section 2.
 *
 * Deliberately over-redacts: any run of 6+ digits (with common separators) is
 * removed. Short numbers ("0 to 10", "5 minutes", "Rs 500", "2026") survive so
 * answers stay classifiable.
 */

const TOKENS = {
  email: '[EMAIL]',
  card: '[CARD]',
  phone: '[PHONE]',
  account: '[ACCOUNT]',
};

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// IBAN-like: 2 letters, 2 check digits, then 11-30 alphanumerics, optionally grouped by spaces.
const IBAN_RE = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/g;
// A digit run, optionally starting with "+", allowing single space / dot / dash / parens between digits.
const DIGIT_RUN_RE = /\+?\(?\d(?:[ .\-()]{0,2}\d)+/g;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function classifyDigitRun(match) {
  const digits = match.replace(/\D/g, '');
  const n = digits.length;
  if (n < 6) return null; // too short to identify anyone
  if (ISO_DATE_RE.test(match)) return null;
  const hasPlus = match.startsWith('+');
  const hasSeparators = /[ .\-()]/.test(match);
  if (!hasPlus && n >= 13 && n <= 19) return 'card';
  if (hasPlus && n >= 7 && n <= 15) return 'phone';
  if (hasSeparators && n >= 7 && n <= 12) return 'phone';
  return 'account';
}

/**
 * @param {string} text
 * @returns {{text: string, counts: {email:number, card:number, phone:number, account:number}}}
 */
function redact(text) {
  const counts = { email: 0, card: 0, phone: 0, account: 0 };
  if (typeof text !== 'string' || text === '') return { text: text ?? '', counts };

  let out = text.replace(EMAIL_RE, () => {
    counts.email += 1;
    return TOKENS.email;
  });
  out = out.replace(IBAN_RE, () => {
    counts.account += 1;
    return TOKENS.account;
  });
  out = out.replace(DIGIT_RUN_RE, (m) => {
    const kind = classifyDigitRun(m);
    if (!kind) return m;
    counts[kind] += 1;
    return TOKENS[kind];
  });
  return { text: out, counts };
}

/** Convenience: redacted string only. */
function redactText(text) {
  return redact(text).text;
}

module.exports = { redact, redactText, TOKENS };
