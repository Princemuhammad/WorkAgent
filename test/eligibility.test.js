'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { decide, REASONS, samplingBucket } = require('../lib/eligibility');
const config = require('../config/eligibility.json');

const NOW = Date.parse('2026-12-02T10:00:00Z');
const base = {
  consent_service_feedback: true, last_surveyed_at: null,
  open_complaint: false, fraud_case: false, vulnerable: false,
};
const conv = { id: 'conv-1', last_inbound_at: new Date(NOW - 60 * 60 * 1000).toISOString() };
const run = (over = {}) => decide({ customer: { ...base, ...over.customer }, conversation: { ...conv, ...over.conversation }, config: { ...config, ...over.config }, now: NOW, hasActiveSession: over.active });

test('eligible', () => {
  const d = run();
  assert.equal(d.eligible, true);
  assert.equal(d.reason, REASONS.ELIGIBLE);
});

test('no customer', () => {
  assert.equal(decide({ customer: null, conversation: conv, config, now: NOW }).reason, REASONS.NO_CUSTOMER);
});

test('outside 24h window, or no inbound at all', () => {
  assert.equal(run({ conversation: { last_inbound_at: new Date(NOW - 25 * 3600e3).toISOString() } }).reason, REASONS.OUTSIDE_WINDOW);
  assert.equal(run({ conversation: { last_inbound_at: null } }).reason, REASONS.OUTSIDE_WINDOW);
  assert.equal(run({ conversation: { last_inbound_at: new Date(NOW - 23.9 * 3600e3).toISOString() } }).eligible, true);
});

test('active session blocks a second survey', () => {
  assert.equal(run({ active: true }).reason, REASONS.ACTIVE_SESSION);
});

test('no consent', () => {
  const d = run({ customer: { consent_service_feedback: false } });
  assert.deepEqual([d.eligible, d.reason], [false, REASONS.NO_CONSENT]);
});

test('exclusion flags', () => {
  assert.equal(run({ customer: { open_complaint: true } }).reason, 'EXCLUDED_OPEN_COMPLAINT');
  assert.equal(run({ customer: { fraud_case: true } }).reason, 'EXCLUDED_FRAUD_CASE');
  assert.equal(run({ customer: { vulnerable: true } }).reason, 'EXCLUDED_VULNERABLE');
});

test('frequency window, and 0 disables it for demos', () => {
  const recent = { last_surveyed_at: new Date(NOW - 5 * 86400e3).toISOString() };
  assert.equal(run({ customer: recent }).reason, REASONS.SURVEYED_RECENTLY);
  assert.equal(run({ customer: recent, config: { frequency_window_days: 0 } }).eligible, true);
  assert.equal(run({ customer: { last_surveyed_at: new Date(NOW - 31 * 86400e3).toISOString() } }).eligible, true);
});

test('sampling is deterministic and respects the percentage', () => {
  assert.equal(samplingBucket('conv-1'), samplingBucket('conv-1'));
  assert.equal(run({ config: { sampling_percent: 0 } }).reason, REASONS.NOT_SAMPLED);
  assert.equal(run({ config: { sampling_percent: 100 } }).eligible, true);
  let inSample = 0;
  for (let i = 0; i < 2000; i++) {
    if (decide({ customer: base, conversation: { id: `c-${i}`, last_inbound_at: conv.last_inbound_at }, config: { ...config, sampling_percent: 25 }, now: NOW }).eligible) inSample++;
  }
  assert.ok(inSample > 400 && inSample < 600, `~25% sampled, got ${inSample}/2000`);
});
