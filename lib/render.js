'use strict';
/**
 * Channel-neutral message spec -> WhatsApp Cloud API / Messenger Send API body.
 * CLAUDE.md section 5.4. Limits are enforced by throwing RenderError; nothing
 * is ever truncated.
 *
 * Message spec (produced by lib/qxMap.js, or by the engine for system messages):
 *   {
 *     kind: 'message' | 'choice' | 'free_text' | 'number',
 *     text: string,                                   // body text, already in the session language
 *     options?: [{ payload, title, description? }],   // 'choice'; also 'number' (0-10) for Messenger
 *     skip?: { payload, title } | null,               // 'free_text' that is not forced
 *     listButton?: string,                            // WhatsApp list button label (messages.json)
 *     numberPrompt?: string,                          // WhatsApp NPS prompt (messages.json)
 *   }
 *
 * Docs relied on (read 2026-12-02):
 *  - WhatsApp reply buttons: https://developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-reply-buttons-messages
 *  - WhatsApp list messages: https://developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-list-messages
 *  - Messenger quick replies: https://developers.facebook.com/docs/messenger-platform/send-messages/quick-replies
 */

const LIMITS = Object.freeze({
  whatsapp: {
    maxButtons: 3,
    buttonTitle: 20,
    buttonId: 256,
    maxListRows: 10,
    listRowTitle: 24,
    listRowId: 200,
    listRowDescription: 72,
    listButton: 20,
    buttonBody: 1024,
    listBody: 4096,
    textBody: 4096,
  },
  messenger: {
    maxQuickReplies: 13,
    quickReplyTitle: 20,
    quickReplyPayload: 1000,
    // Not confirmed: the Send API reference page could not be read on 2026-12-02.
    // 2000 is the long-standing documented Messenger text limit; verify at M6.
    text: 2000,
  },
});

class RenderError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'RenderError';
    this.code = code;
  }
}

const len = (s) => [...String(s ?? '')].length; // count code points, not UTF-16 units

function check(cond, code, message) {
  if (!cond) throw new RenderError(code, message);
}

function requireText(spec) {
  check(typeof spec?.text === 'string' && spec.text.trim() !== '', 'EMPTY_TEXT', 'message text is empty');
}

function checkOptions(options, { maxCount, titleMax, idMax, idName, descMax }) {
  check(Array.isArray(options) && options.length > 0, 'NO_OPTIONS', 'choice has no options');
  check(options.length <= maxCount, 'TOO_MANY_OPTIONS', `${options.length} options exceeds limit ${maxCount}`);
  const seen = new Set();
  for (const o of options) {
    check(typeof o.title === 'string' && o.title.trim() !== '', 'EMPTY_TITLE', 'option title is empty');
    check(len(o.title) <= titleMax, 'TITLE_TOO_LONG', `option title "${o.title}" is ${len(o.title)} chars, limit ${titleMax}`);
    check(typeof o.payload === 'string' && o.payload !== '', 'EMPTY_PAYLOAD', 'option payload is empty');
    check(len(o.payload) <= idMax, 'PAYLOAD_TOO_LONG', `${idName} is ${len(o.payload)} chars, limit ${idMax}`);
    if (descMax !== undefined && o.description !== undefined && o.description !== null) {
      check(len(o.description) <= descMax, 'DESCRIPTION_TOO_LONG', `description is ${len(o.description)} chars, limit ${descMax}`);
    }
    const key = o.title.trim().toLowerCase();
    check(!seen.has(key), 'DUPLICATE_TITLE', `duplicate option title "${o.title}"`);
    seen.add(key);
  }
}

// ---------------------------------------------------------------- WhatsApp

function waBase(userId) {
  return { messaging_product: 'whatsapp', recipient_type: 'individual', to: String(userId) };
}

function waText(userId, text) {
  const L = LIMITS.whatsapp;
  check(len(text) <= L.textBody, 'TEXT_TOO_LONG', `text is ${len(text)} chars, limit ${L.textBody}`);
  return { ...waBase(userId), type: 'text', text: { body: text, preview_url: false } };
}

function waButtons(userId, text, options) {
  const L = LIMITS.whatsapp;
  check(len(text) <= L.buttonBody, 'TEXT_TOO_LONG', `body is ${len(text)} chars, limit ${L.buttonBody}`);
  checkOptions(options, { maxCount: L.maxButtons, titleMax: L.buttonTitle, idMax: L.buttonId, idName: 'button id' });
  return {
    ...waBase(userId),
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text },
      action: { buttons: options.map((o) => ({ type: 'reply', reply: { id: o.payload, title: o.title } })) },
    },
  };
}

function waList(userId, text, options, listButton) {
  const L = LIMITS.whatsapp;
  check(len(text) <= L.listBody, 'TEXT_TOO_LONG', `body is ${len(text)} chars, limit ${L.listBody}`);
  check(typeof listButton === 'string' && listButton.trim() !== '', 'NO_LIST_BUTTON', 'list button label missing');
  check(len(listButton) <= L.listButton, 'TITLE_TOO_LONG', `list button "${listButton}" exceeds ${L.listButton}`);
  checkOptions(options, {
    maxCount: L.maxListRows,
    titleMax: L.listRowTitle,
    idMax: L.listRowId,
    idName: 'list row id',
    descMax: L.listRowDescription,
  });
  return {
    ...waBase(userId),
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text },
      action: {
        button: listButton,
        // One section: its title is optional when there is a single section.
        sections: [
          {
            rows: options.map((o) => {
              const row = { id: o.payload, title: o.title };
              if (o.description) row.description = o.description;
              return row;
            }),
          },
        ],
      },
    },
  };
}

function renderWhatsApp(userId, spec) {
  requireText(spec);
  const L = LIMITS.whatsapp;
  switch (spec.kind) {
    case 'message':
      return waText(userId, spec.text);
    case 'choice': {
      const n = spec.options?.length ?? 0;
      if (n >= 1 && n <= L.maxButtons) return waButtons(userId, spec.text, spec.options);
      if (n > L.maxButtons && n <= L.maxListRows) return waList(userId, spec.text, spec.options, spec.listButton);
      throw new RenderError('UNSUPPORTED_CHOICE_COUNT', `WhatsApp cannot render ${n} choices natively (max ${L.maxListRows})`);
    }
    case 'free_text':
      return spec.skip ? waButtons(userId, spec.text, [spec.skip]) : waText(userId, spec.text);
    case 'number': {
      // NPS on WhatsApp: 11 options exceed both buttons and list, so ask for a typed number.
      check(typeof spec.numberPrompt === 'string' && spec.numberPrompt !== '', 'NO_NUMBER_PROMPT', 'number prompt missing');
      return waText(userId, `${spec.text}\n\n${spec.numberPrompt}`);
    }
    default:
      throw new RenderError('UNKNOWN_KIND', `unknown spec kind "${spec.kind}"`);
  }
}

// --------------------------------------------------------------- Messenger

function msText(text) {
  const L = LIMITS.messenger;
  check(len(text) <= L.text, 'TEXT_TOO_LONG', `text is ${len(text)} chars, limit ${L.text}`);
}

function msMessage(userId, message) {
  // messaging_type RESPONSE: reply inside the standard 24-hour messaging window.
  return { recipient: { id: String(userId) }, messaging_type: 'RESPONSE', message };
}

function msQuickReplies(userId, text, options) {
  const L = LIMITS.messenger;
  msText(text);
  checkOptions(options, {
    maxCount: L.maxQuickReplies,
    titleMax: L.quickReplyTitle,
    idMax: L.quickReplyPayload,
    idName: 'quick reply payload',
  });
  return msMessage(userId, {
    text,
    quick_replies: options.map((o) => ({ content_type: 'text', title: o.title, payload: o.payload })),
  });
}

function renderMessenger(userId, spec) {
  requireText(spec);
  switch (spec.kind) {
    case 'message':
      msText(spec.text);
      return msMessage(userId, { text: spec.text });
    case 'choice':
      return msQuickReplies(userId, spec.text, spec.options);
    case 'free_text':
      if (spec.skip) return msQuickReplies(userId, spec.text, [spec.skip]);
      msText(spec.text);
      return msMessage(userId, { text: spec.text });
    case 'number':
      check((spec.options?.length ?? 0) === 11, 'NPS_OPTIONS', 'Messenger NPS needs exactly 11 options (0-10)');
      return msQuickReplies(userId, spec.text, spec.options);
    default:
      throw new RenderError('UNKNOWN_KIND', `unknown spec kind "${spec.kind}"`);
  }
}

/**
 * @param {'whatsapp'|'messenger'} channel
 * @param {string} userId wa_id or PSID
 * @param {object} spec message spec (see header)
 * @returns {object} request body for POST /{phone-number-id}/messages or /me/messages
 */
function render(channel, userId, spec) {
  if (channel === 'whatsapp') return renderWhatsApp(userId, spec);
  if (channel === 'messenger') return renderMessenger(userId, spec);
  throw new RenderError('UNKNOWN_CHANNEL', `unknown channel "${channel}"`);
}

/** Describe how a spec would render, without building it (used by qx-inspect). */
function describe(channel, spec) {
  const n = spec.options?.length ?? 0;
  if (channel === 'whatsapp') {
    if (spec.kind === 'choice') return n <= 3 ? 'reply buttons' : n <= 10 ? 'list message' : 'UNSUPPORTED';
    if (spec.kind === 'free_text') return spec.skip ? 'free text + Skip button' : 'free text';
    if (spec.kind === 'number') return 'typed number 0-10';
    return 'plain message';
  }
  if (spec.kind === 'choice') return n <= 13 ? 'quick replies' : 'UNSUPPORTED';
  if (spec.kind === 'free_text') return spec.skip ? 'free text + Skip quick reply' : 'free text';
  if (spec.kind === 'number') return 'quick replies 0-10';
  return 'plain message';
}

module.exports = { LIMITS, RenderError, render, renderWhatsApp, renderMessenger, describe };
