'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const n = require('../lib/normalise');
const { loadFixture, readFixture } = require('./helpers');

const SID = '11111111-2222-4333-8444-555555555555';

test('WhatsApp text -> text event', () => {
  const [e, ...rest] = n.normalise(loadFixture('meta/wa-text.json'));
  assert.equal(rest.length, 0);
  assert.deepEqual(e, {
    channel: 'whatsapp', userId: '23050000001', messageId: 'wamid.TEST_TEXT_0001',
    type: 'text', payload: null, text: 'it was alright I guess', ts: 1764673200000,
  });
});

test('WhatsApp button_reply -> button event with payload', () => {
  const [e] = n.normalise(loadFixture('meta/wa-button-reply.json'));
  assert.equal(e.type, 'button');
  assert.equal(e.payload, `qx|${SID}|QID1|1`);
  assert.equal(e.text, 'Good');
});

test('WhatsApp list_reply -> button event', () => {
  const [e] = n.normalise(loadFixture('meta/wa-list-reply.json'));
  assert.equal(e.type, 'button');
  assert.equal(e.payload, `qx|${SID}|QID9|4`);
});

test('WhatsApp user without phone falls back to from_user_id (BSUID)', () => {
  const [e] = n.normalise(loadFixture('meta/wa-bsuid-text.json'));
  assert.equal(e.userId, 'US.10000000000000000001');
});

test('WhatsApp image -> other', () => {
  const [e] = n.normalise(loadFixture('meta/wa-image.json'));
  assert.equal(e.type, 'other');
});

test('WhatsApp status callback ignored', () => {
  assert.deepEqual(n.normalise(loadFixture('meta/wa-status.json')), []);
});

test('Messenger text -> text event', () => {
  const [e] = n.normalise(loadFixture('meta/ms-text.json'));
  assert.deepEqual(e, {
    channel: 'messenger', userId: 'PSID_TEST_0001', messageId: 'm_TEST_TEXT_0001',
    type: 'text', payload: null, text: 'not great to be honest', ts: 1764673200123,
  });
});

test('Messenger quick reply -> button event', () => {
  const [e] = n.normalise(loadFixture('meta/ms-quick-reply.json'));
  assert.equal(e.type, 'button');
  assert.equal(e.payload, `qx|${SID}|QID1|1`);
});

test('Messenger postback (messaging shape) -> button event', () => {
  const [e] = n.normalise(loadFixture('meta/ms-postback.json'));
  assert.equal(e.type, 'button');
  assert.equal(e.messageId, 'm_TEST_PB_0001');
  assert.ok(n.parsePayload(e.payload).skip);
});

test('Messenger postback (changes shape, user_ref, no mid) gets a stable id', () => {
  const a = n.normalise(loadFixture('meta/ms-postback-changes.json'));
  const b = n.normalise(loadFixture('meta/ms-postback-changes.json'));
  assert.equal(a.length, 1);
  assert.equal(a[0].userId, 'USERREF_TEST_0001');
  assert.equal(a[0].messageId, b[0].messageId);
  assert.equal(a[0].ts, 1764673225123);
});

test('Messenger echo, delivery and read ignored', () => {
  for (const f of ['ms-echo.json', 'ms-delivery.json', 'ms-read.json']) {
    assert.deepEqual(n.normalise(loadFixture(`meta/${f}`)), [], f);
  }
});

test('unknown object -> []', () => {
  assert.deepEqual(n.normalise({ object: 'instagram', entry: [] }), []);
  assert.deepEqual(n.normalise(null), []);
});

test('payload round trip and rejection', () => {
  const p = n.buildPayload(SID, 'QID1', '2');
  assert.deepEqual(n.parsePayload(p), { sessionId: SID, qid: 'QID1', choiceId: '2', skip: false });
  assert.equal(n.parsePayload('hello'), null);
  assert.equal(n.parsePayload('qx|a|b'), null);
  assert.equal(n.parsePayload('xx|a|b|c'), null);
  assert.equal(n.parsePayload('qx||b|c'), null);
  assert.throws(() => n.buildPayload(SID, 'Q|1', '2'));
  assert.ok(n.buildPayload(SID, 'QID1', n.SKIP_CHOICE).length <= 200, 'fits WhatsApp list row id limit');
});

test('signature verification on raw body', () => {
  const raw = readFixture('meta/wa-text.json');
  const sig = n.signBody(raw, 'test-secret');
  assert.ok(n.verifySignature(raw, sig, 'test-secret'));
  assert.ok(!n.verifySignature(raw, sig, 'other-secret'));
  assert.ok(!n.verifySignature(raw + ' ', sig, 'test-secret'));
  assert.ok(!n.verifySignature(raw, 'sha1=abc', 'test-secret'));
  assert.ok(!n.verifySignature(raw, undefined, 'test-secret'));
  assert.ok(!n.verifySignature(raw, sig, ''));
  // Re-serialising the parsed body would change bytes: verify must use the raw string.
  assert.ok(!n.verifySignature(JSON.stringify(JSON.parse(raw)), sig, 'test-secret'));
});

test('GET verification handshake', () => {
  const q = { 'hub.mode': 'subscribe', 'hub.verify_token': 'tok', 'hub.challenge': '12345' };
  assert.deepEqual(n.verifyChallenge(q, 'tok'), { status: 200, body: '12345' });
  assert.equal(n.verifyChallenge(q, 'nope').status, 403);
  assert.equal(n.verifyChallenge({ ...q, 'hub.mode': 'x' }, 'tok').status, 403);
  assert.equal(n.verifyChallenge(q, '').status, 403);
});
