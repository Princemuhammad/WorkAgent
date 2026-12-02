'use strict';
/**
 * Survey eligibility: the POC stand-in for the CI-Journeys decision
 * (CLAUDE.md section 5.5). Pure: the caller loads the customer and
 * conversation rows and records the returned decision in survey_decisions.
 *
 * Checks run in this order; the first failure is the reason code:
 *   NO_CUSTOMER, OUTSIDE_WINDOW, ACTIVE_SESSION, NO_CONSENT,
 *   EXCLUDED_<FLAG>, SURVEYED_RECENTLY, NOT_SAMPLED  -> eligible=false
 *   ELIGIBLE                                         -> eligible=true
 */

const REASONS = Object.freeze({
  ELIGIBLE: 'ELIGIBLE',
  NO_CUSTOMER: 'NO_CUSTOMER',
  OUTSIDE_WINDOW: 'OUTSIDE_WINDOW',
  ACTIVE_SESSION: 'ACTIVE_SESSION',
  NO_CONSENT: 'NO_CONSENT',
  SURVEYED_RECENTLY: 'SURVEYED_RECENTLY',
  NOT_SAMPLED: 'NOT_SAMPLED',
});

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** FNV-1a 32-bit. Deterministic, dependency-free, stable across runtimes. */
function fnv1a(str) {
  let h = 0x811c9dc5;
  const bytes = new TextEncoder().encode(String(str));
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Bucket in [0, 100) with two decimals, from the conversation ID. */
function samplingBucket(conversationId) {
  return (fnv1a(conversationId) % 10000) / 100;
}

function toMs(v) {
  if (v === null || v === undefined || v === '') return null;
  const ms = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * @param {object} input
 * @param {object|null} input.customer   customers row (snake_case columns)
 * @param {object} input.conversation    {id, last_inbound_at}
 * @param {object} input.config          config/eligibility.json
 * @param {boolean} [input.hasActiveSession]
 * @param {number|Date|string} [input.now]
 * @returns {{eligible: boolean, reason: string, details: object}}
 */
function decide({ customer, conversation, config, hasActiveSession = false, now = Date.now() }) {
  const nowMs = toMs(now);
  const no = (reason, details = {}) => ({ eligible: false, reason, details });

  if (!customer) return no(REASONS.NO_CUSTOMER);

  const windowHours = Number(config?.service_window_hours ?? 24);
  const lastInbound = toMs(conversation?.last_inbound_at);
  if (lastInbound === null || nowMs - lastInbound > windowHours * HOUR_MS) {
    return no(REASONS.OUTSIDE_WINDOW, {
      last_inbound_at: lastInbound === null ? null : new Date(lastInbound).toISOString(),
      window_hours: windowHours,
    });
  }

  if (hasActiveSession) return no(REASONS.ACTIVE_SESSION);

  if (customer.consent_service_feedback !== true) return no(REASONS.NO_CONSENT);

  for (const flag of config?.exclusion_flags ?? []) {
    if (customer[flag] === true) return no(`EXCLUDED_${String(flag).toUpperCase()}`, { flag });
  }

  const windowDays = Number(config?.frequency_window_days ?? 30);
  const lastSurveyed = toMs(customer.last_surveyed_at);
  if (windowDays > 0 && lastSurveyed !== null && nowMs - lastSurveyed < windowDays * DAY_MS) {
    return no(REASONS.SURVEYED_RECENTLY, {
      last_surveyed_at: new Date(lastSurveyed).toISOString(),
      frequency_window_days: windowDays,
    });
  }

  const pct = Number(config?.sampling_percent ?? 100);
  const bucket = samplingBucket(conversation?.id ?? '');
  if (!(bucket < pct)) return no(REASONS.NOT_SAMPLED, { bucket, sampling_percent: pct });

  return { eligible: true, reason: REASONS.ELIGIBLE, details: { bucket, sampling_percent: pct } };
}

module.exports = { REASONS, decide, samplingBucket, fnv1a };
