'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../lib/llmSchema');

const allowed = { kind: 'choice', choices: [{ id: '1', label: 'Good' }, { id: '2', label: 'Okay' }, { id: '3', label: 'Poor' }] };
const good = { mapped_choice_id: '2', mapped_number: null, confidence: 0.86, sentiment: 'neutral', topics: [], complaint: false, fraud_signal: false, vulnerability: false };

test('valid output passes (string or object)', () => {
  assert.deepEqual(L.validate(JSON.stringify(good), allowed), { ok: true, value: good });
  assert.equal(L.validate(good, allowed).ok, true);
});

test('invalid JSON / shapes fail', () => {
  assert.equal(L.validate('```json\n{}\n```', allowed).ok, false);
  assert.equal(L.validate('[]', allowed).ok, false);
  const r = L.validate({ ...good, extra: 1 }, allowed);
  assert.ok(r.errors.includes('unexpected key extra'));
  const { topics, ...missing } = good;
  assert.ok(L.validate(missing, allowed).errors.includes('missing key topics'));
});

test('choice id must be one of the question choices', () => {
  assert.equal(L.validate({ ...good, mapped_choice_id: '9' }, allowed).ok, false);
  assert.equal(L.validate({ ...good, mapped_choice_id: 'Okay' }, allowed).ok, false);
  assert.equal(L.validate({ ...good, mapped_choice_id: '2' }, { kind: 'none' }).ok, false);
});

test('number mapping range and type', () => {
  const nps = { kind: 'number', min: 0, max: 10 };
  const base = { ...good, mapped_choice_id: null };
  assert.equal(L.validate({ ...base, mapped_number: 8 }, nps).ok, true);
  assert.equal(L.validate({ ...base, mapped_number: 11 }, nps).ok, false);
  assert.equal(L.validate({ ...base, mapped_number: 7.5 }, nps).ok, false);
  assert.equal(L.validate({ ...base, mapped_number: 3 }, allowed).ok, false);
});

test('enums, ranges, booleans', () => {
  assert.equal(L.validate({ ...good, confidence: 1.2 }, allowed).ok, false);
  assert.equal(L.validate({ ...good, sentiment: 'angry' }, allowed).ok, false);
  assert.equal(L.validate({ ...good, topics: ['queue'] }, allowed).ok, false);
  assert.equal(L.validate({ ...good, topics: ['fees', 'fees'] }, allowed).ok, false);
  assert.equal(L.validate({ ...good, complaint: 'no' }, allowed).ok, false);
});

test('confidence threshold 0.7', () => {
  assert.deepEqual(L.acceptMapping(good, 0.7), { accepted: true, choiceId: '2', number: null });
  assert.equal(L.acceptMapping({ ...good, confidence: 0.69 }, 0.7).accepted, false);
  assert.equal(L.acceptMapping({ ...good, confidence: 0.7 }, 0.7).accepted, true);
  assert.equal(L.acceptMapping({ ...good, mapped_choice_id: null }, 0.7).accepted, false);
  assert.deepEqual(L.acceptMapping({ ...good, mapped_choice_id: null, mapped_number: 0 }, 0.7), { accepted: true, choiceId: null, number: 0 });
  assert.equal(L.acceptMapping(L.UNCLASSIFIED, 0).accepted, false);
});

test('escalation flags', () => {
  assert.equal(L.isEscalation({ ...good, fraud_signal: true }), true);
  assert.equal(L.isEscalation({ ...good, complaint: true }), true);
  assert.equal(L.isEscalation({ ...good, vulnerability: true }), false);
  assert.equal(L.isEscalation(L.UNCLASSIFIED), false);
});

test('prompt carries the real Qualtrics choices and isolates the reply', () => {
  const [sys, user] = L.buildMessages({ questionText: 'How was your experience today?', questionType: 'MC', allowed, text: 'it was alright I guess' });
  assert.equal(sys.role, 'system');
  assert.match(sys.content, /never write messages to the customer/);
  assert.match(user.content, /id "2": Okay/);
  assert.match(user.content, /"""\nit was alright I guess\n"""/);
  assert.deepEqual(L.JSON_SCHEMA.required, [...L.OUTPUT_KEYS]);
});
