'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { render, describe: how, RenderError } = require('../lib/render');

const opts = (n, title = (i) => `Option ${i + 1}`) => Array.from({ length: n }, (_, i) => ({ payload: `qx|s|QID1|${i + 1}`, title: title(i) }));
const throwsCode = (fn, code) => assert.throws(fn, (e) => e instanceof RenderError && e.code === code);

test('WhatsApp: 1-3 choices -> reply buttons', () => {
  const body = render('whatsapp', '23050000001', { kind: 'choice', text: 'How was it?', options: opts(3) });
  assert.equal(body.messaging_product, 'whatsapp');
  assert.equal(body.to, '23050000001');
  assert.equal(body.interactive.type, 'button');
  assert.deepEqual(body.interactive.action.buttons[0], { type: 'reply', reply: { id: 'qx|s|QID1|1', title: 'Option 1' } });
});

test('WhatsApp: 4-10 choices -> list; 11+ unsupported', () => {
  const body = render('whatsapp', 'u', { kind: 'choice', text: 'Pick', options: opts(10), listButton: 'Choose' });
  assert.equal(body.interactive.type, 'list');
  assert.equal(body.interactive.action.button, 'Choose');
  assert.equal(body.interactive.action.sections[0].rows.length, 10);
  throwsCode(() => render('whatsapp', 'u', { kind: 'choice', text: 'Pick', options: opts(11), listButton: 'Choose' }), 'UNSUPPORTED_CHOICE_COUNT');
  throwsCode(() => render('whatsapp', 'u', { kind: 'choice', text: 'Pick', options: opts(5) }), 'NO_LIST_BUTTON');
});

test('WhatsApp: title limits throw, never truncate', () => {
  throwsCode(() => render('whatsapp', 'u', { kind: 'choice', text: 'x', options: opts(2, () => 'x'.repeat(21)) }), 'TITLE_TOO_LONG');
  // 21-24 chars allowed in a list row but not on a button
  const long = (i) => `${'y'.repeat(22)}${i}`;
  assert.ok(render('whatsapp', 'u', { kind: 'choice', text: 'x', options: opts(4, long), listButton: 'Choose' }));
  throwsCode(() => render('whatsapp', 'u', { kind: 'choice', text: 'x', options: opts(4, () => 'z'.repeat(25)), listButton: 'Choose' }), 'TITLE_TOO_LONG');
  throwsCode(() => render('whatsapp', 'u', { kind: 'choice', text: 'x', options: [{ payload: 'a', title: 'Same' }, { payload: 'b', title: 'same' }] }), 'DUPLICATE_TITLE');
});

test('WhatsApp: free text with and without Skip', () => {
  const withSkip = render('whatsapp', 'u', { kind: 'free_text', text: 'Comment?', skip: { payload: 'qx|s|QID4|__skip', title: 'Skip' } });
  assert.equal(withSkip.interactive.action.buttons.length, 1);
  const plain = render('whatsapp', 'u', { kind: 'free_text', text: 'Comment?' });
  assert.deepEqual(plain.text, { body: 'Comment?', preview_url: false });
});

test('WhatsApp: NPS -> typed number prompt', () => {
  const body = render('whatsapp', 'u', { kind: 'number', text: 'Recommend us?', numberPrompt: 'Reply with a number from 0 to 10.' });
  assert.equal(body.type, 'text');
  assert.match(body.text.body, /Recommend us\?\n\nReply with a number from 0 to 10\./);
});

test('Messenger: choices -> quick replies (<=13)', () => {
  const body = render('messenger', 'PSID_TEST_0001', { kind: 'choice', text: 'How was it?', options: opts(13) });
  assert.deepEqual(body.recipient, { id: 'PSID_TEST_0001' });
  assert.equal(body.messaging_type, 'RESPONSE');
  assert.equal(body.message.quick_replies.length, 13);
  assert.deepEqual(body.message.quick_replies[0], { content_type: 'text', title: 'Option 1', payload: 'qx|s|QID1|1' });
  throwsCode(() => render('messenger', 'p', { kind: 'choice', text: 'x', options: opts(14) }), 'TOO_MANY_OPTIONS');
  throwsCode(() => render('messenger', 'p', { kind: 'choice', text: 'x', options: opts(2, () => 'w'.repeat(21)) }), 'TITLE_TOO_LONG');
});

test('Messenger: NPS 0-10 quick replies; free text skip; plain message', () => {
  const nps = Array.from({ length: 11 }, (_, i) => ({ payload: `qx|s|QID5|${i}`, title: String(i) }));
  assert.equal(render('messenger', 'p', { kind: 'number', text: 'NPS', options: nps }).message.quick_replies.length, 11);
  assert.equal(render('messenger', 'p', { kind: 'free_text', text: 'c', skip: { payload: 'qx|s|QID4|__skip', title: 'Skip' } }).message.quick_replies.length, 1);
  assert.deepEqual(render('messenger', 'p', { kind: 'message', text: 'Thanks' }).message, { text: 'Thanks' });
});

test('empty text, unknown kind, unknown channel', () => {
  throwsCode(() => render('whatsapp', 'u', { kind: 'message', text: ' ' }), 'EMPTY_TEXT');
  throwsCode(() => render('whatsapp', 'u', { kind: 'matrix', text: 'x' }), 'UNKNOWN_KIND');
  throwsCode(() => render('sms', 'u', { kind: 'message', text: 'x' }), 'UNKNOWN_CHANNEL');
});

test('describe() for the inspector', () => {
  assert.equal(how('whatsapp', { kind: 'choice', options: opts(3) }), 'reply buttons');
  assert.equal(how('whatsapp', { kind: 'choice', options: opts(7) }), 'list message');
  assert.equal(how('whatsapp', { kind: 'choice', options: opts(12) }), 'UNSUPPORTED');
  assert.equal(how('messenger', { kind: 'choice', options: opts(12) }), 'quick replies');
});
