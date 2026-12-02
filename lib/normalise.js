'use strict';
/**
 * Meta webhook payload -> common event (CLAUDE.md section 5.1).
 *
 * Pure functions, no I/O. Inlined into the n8n inbound workflows by
 * scripts/build-workflows.js.
 *
 * Docs relied on (read 2026-12-02):
 *  - WhatsApp messages webhook: https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/payload-examples
 *  - Messenger messages / postbacks / echoes / deliveries / reads:
 *    https://developers.facebook.com/docs/messenger-platform/reference/webhook-events/
 *  - Signature: https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks
 */
const crypto = require('crypto');

const PAYLOAD_PREFIX = 'qx';
const SKIP_CHOICE = '__skip';

/** Encode a button / quick-reply payload: qx|<sessionId>|<QID>|<choiceId>. */
function buildPayload(sessionId, qid, choiceId) {
  for (const [name, v] of [['sessionId', sessionId], ['qid', qid], ['choiceId', choiceId]]) {
    if (typeof v !== 'string' || v === '' || v.includes('|')) {
      throw new Error(`buildPayload: invalid ${name}: ${JSON.stringify(v)}`);
    }
  }
  return [PAYLOAD_PREFIX, sessionId, qid, choiceId].join('|');
}

/** Decode a payload. Returns null for anything that isn't ours. */
function parsePayload(payload) {
  if (typeof payload !== 'string') return null;
  const parts = payload.split('|');
  if (parts.length !== 4 || parts[0] !== PAYLOAD_PREFIX || parts.some((p) => p === '')) return null;
  const [, sessionId, qid, choiceId] = parts;
  return { sessionId, qid, choiceId, skip: choiceId === SKIP_CHOICE };
}

function event(fields) {
  return {
    channel: fields.channel,
    userId: fields.userId,
    messageId: fields.messageId,
    type: fields.type,
    payload: fields.payload ?? null,
    text: fields.text ?? null,
    ts: fields.ts,
  };
}

/**
 * WhatsApp: entry[].changes[].value.messages[]. Status callbacks
 * (value.statuses[]) are ignored.
 */
function normaliseWhatsApp(body) {
  const out = [];
  for (const entry of body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const value = change?.value;
      if (change?.field !== 'messages' || !value) continue;
      for (const m of value.messages ?? []) {
        // `from` (wa_id) can be absent for users who have a username and no
        // exposed phone number; Meta then sends only `from_user_id` (BSUID).
        const userId = m.from || m.from_user_id;
        if (!userId || !m.id) continue;
        const ts = Number(m.timestamp) * 1000; // seconds, as a string
        const base = { channel: 'whatsapp', userId: String(userId), messageId: m.id, ts };
        if (m.type === 'text') {
          out.push(event({ ...base, type: 'text', text: m.text?.body ?? '' }));
        } else if (m.type === 'interactive') {
          const reply = m.interactive?.button_reply || m.interactive?.list_reply;
          if (reply) out.push(event({ ...base, type: 'button', payload: reply.id, text: reply.title ?? null }));
          else out.push(event({ ...base, type: 'other' }));
        } else if (m.type === 'button') {
          // Quick-reply button on a template message.
          out.push(event({ ...base, type: 'button', payload: m.button?.payload ?? null, text: m.button?.text ?? null }));
        } else {
          out.push(event({ ...base, type: 'other' }));
        }
      }
    }
  }
  return out;
}

function messengerEvent(ev) {
  const userId = ev?.sender?.id || ev?.sender?.user_ref;
  if (!userId) return null;
  const ts = Number(ev.timestamp);
  const base = { channel: 'messenger', userId: String(userId), ts };

  if (ev.message) {
    const msg = ev.message;
    if (msg.is_echo) return null; // our own outbound message
    if (!msg.mid) return null;
    if (msg.quick_reply) {
      return event({ ...base, messageId: msg.mid, type: 'button', payload: msg.quick_reply.payload ?? null, text: msg.text ?? null });
    }
    if (typeof msg.text === 'string') return event({ ...base, messageId: msg.mid, type: 'text', text: msg.text });
    return event({ ...base, messageId: msg.mid, type: 'other' });
  }
  if (ev.postback) {
    // Postbacks may arrive without `mid`; synthesise a stable id so retries still dedupe.
    const messageId = ev.postback.mid || `postback:${userId}:${ev.timestamp}`;
    return event({ ...base, messageId, type: 'button', payload: ev.postback.payload ?? null, text: ev.postback.title ?? null });
  }
  return null; // delivery, read, reaction, referral, handover...
}

/**
 * Messenger: entry[].messaging[]. The messaging_postbacks reference also shows a
 * `entry[].changes[{field, value}]` wrapper, so both shapes are accepted.
 * Echoes, deliveries and reads are ignored.
 */
function normaliseMessenger(body) {
  const out = [];
  for (const entry of body?.entry ?? []) {
    const raw = [...(entry?.messaging ?? [])];
    for (const change of entry?.changes ?? []) if (change?.value) raw.push(change.value);
    for (const ev of raw) {
      const e = messengerEvent(ev);
      if (e) out.push(e);
    }
  }
  return out;
}

/** Dispatch on the webhook `object`. Returns [] for anything unrecognised. */
function normalise(body) {
  if (body?.object === 'whatsapp_business_account') return normaliseWhatsApp(body);
  if (body?.object === 'page') return normaliseMessenger(body);
  return [];
}

/**
 * Verify X-Hub-Signature-256 ("sha256=<hex>") = HMAC-SHA256(rawBody, appSecret).
 * Must be computed over the raw request bytes exactly as received: Meta signs
 * its escaped-Unicode JSON, so re-serialising a parsed object breaks the match.
 */
function verifySignature(rawBody, header, appSecret) {
  if (!appSecret || typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const given = header.slice('sha256='.length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(given)) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'));
}

/** Compute a signature header (used by scripts/simulate.js and tests). */
function signBody(rawBody, appSecret) {
  return 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
}

/**
 * GET webhook verification handshake. Returns {status, body}.
 * hub.mode=subscribe and hub.verify_token must match; echo hub.challenge.
 */
function verifyChallenge(query, verifyToken) {
  const mode = query?.['hub.mode'];
  const token = query?.['hub.verify_token'];
  const challenge = query?.['hub.challenge'];
  if (mode === 'subscribe' && verifyToken && token === verifyToken && typeof challenge === 'string') {
    return { status: 200, body: challenge };
  }
  return { status: 403, body: 'forbidden' };
}

module.exports = {
  PAYLOAD_PREFIX,
  SKIP_CHOICE,
  buildPayload,
  parsePayload,
  normalise,
  normaliseWhatsApp,
  normaliseMessenger,
  verifySignature,
  signBody,
  verifyChallenge,
};
