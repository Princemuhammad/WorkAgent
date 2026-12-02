'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { redact, redactText } = require('../lib/redact');

test('emails', () => {
  assert.equal(redactText('mail me at jane.doe+x@example.co.uk please'), 'mail me at [EMAIL] please');
});

test('card-like numbers 13-19 digits, with or without separators', () => {
  assert.equal(redactText('card 4111 1111 1111 1111 declined'), 'card [CARD] declined');
  assert.equal(redactText('card 4111-1111-1111-1111'), 'card [CARD]');
  assert.equal(redactText('4111111111111'), '[CARD]');
  assert.equal(redactText('6011000990139424123'), '[CARD]'); // 19
});

test('phone numbers', () => {
  assert.equal(redactText('call +230 5123 4567'), 'call [PHONE]');
  assert.equal(redactText('call 5123 4567 tomorrow'), 'call [PHONE] tomorrow');
  assert.equal(redactText('+44 (20) 7946 0958'), '[PHONE]');
});

test('account-like numbers', () => {
  assert.equal(redactText('account 000123456789'), 'account [ACCOUNT]');
  assert.equal(redactText('ref 123456'), 'ref [ACCOUNT]');
  assert.equal(redactText('IBAN MU17 BOMM 0101 1010 3030 0200 000M UR ok'), 'IBAN [ACCOUNT] ok');
});

test('short numbers and dates survive', () => {
  for (const s of ['I would give 8 out of 10', 'waited 45 minutes', 'fee was Rs 500', 'since 2026', 'on 2026-12-02', '12345']) {
    assert.equal(redactText(s), s, s);
  }
});

test('counts and empty input', () => {
  const r = redact('a@b.io and 4111111111111111 and +23051234567');
  assert.deepEqual(r.counts, { email: 1, card: 1, phone: 1, account: 0 });
  assert.equal(redactText(''), '');
  assert.equal(redactText(undefined), '');
});

test('someone took money from my account: no false positives', () => {
  const s = 'someone took money from my account';
  assert.equal(redactText(s), s);
});
