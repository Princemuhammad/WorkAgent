-- Survey bot POC schema (CLAUDE.md section 5.8). Synthetic data only.
-- Applied automatically on an empty Postgres volume; re-apply with scripts/db-reset.sh.

CREATE TABLE customers (
  id                        SERIAL PRIMARY KEY,
  channel                   TEXT NOT NULL CHECK (channel IN ('whatsapp','messenger')),
  user_id                   TEXT NOT NULL,              -- wa_id or PSID
  name                      TEXT,
  language                  TEXT NOT NULL DEFAULT 'EN', -- Qualtrics language code
  consent_service_feedback  BOOLEAN NOT NULL DEFAULT FALSE,
  last_surveyed_at          TIMESTAMPTZ,
  open_complaint            BOOLEAN NOT NULL DEFAULT FALSE,
  fraud_case                BOOLEAN NOT NULL DEFAULT FALSE,
  vulnerable                BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (channel, user_id)
);

CREATE TABLE conversations (
  id               TEXT PRIMARY KEY,                    -- conversationId from the start request
  channel          TEXT NOT NULL CHECK (channel IN ('whatsapp','messenger')),
  user_id          TEXT NOT NULL,
  agent            TEXT,
  queue            TEXT,
  case_id          TEXT,
  language         TEXT,
  last_inbound_at  TIMESTAMPTZ,                         -- drives the 24-hour customer-service window
  closed_at        TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX conversations_user_idx ON conversations (channel, user_id, created_at DESC);

-- One row per eligibility decision. No decision = no survey.
CREATE TABLE survey_decisions (
  id               SERIAL PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES conversations(id),
  eligible         BOOLEAN NOT NULL,
  reason           TEXT NOT NULL,                       -- reason code, see lib/eligibility.js
  details          JSONB,
  decided_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE survey_sessions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  TEXT NOT NULL REFERENCES conversations(id),
  channel          TEXT NOT NULL CHECK (channel IN ('whatsapp','messenger')),
  user_id          TEXT NOT NULL,
  language         TEXT NOT NULL DEFAULT 'EN',
  qx_survey_id     TEXT NOT NULL,
  qx_session_id    TEXT,
  qx_response_id   TEXT,
  current_qid      TEXT,
  current_page     JSONB,                               -- last Qualtrics page, used to map typed replies
  status           TEXT NOT NULL DEFAULT 'starting'
                   CHECK (status IN ('starting','active','completed','abandoned','escalated','error')),
  turns            INTEGER NOT NULL DEFAULT 0,          -- inbound messages counted toward the turn cap
  reasks           INTEGER NOT NULL DEFAULT 0,          -- re-asks on the current question
  error            TEXT,
  started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_inbound_at  TIMESTAMPTZ
);
-- At most one live session per user per channel.
CREATE UNIQUE INDEX survey_sessions_one_active
  ON survey_sessions (channel, user_id) WHERE status IN ('starting','active');

-- Local mirror of answers (production: Dataverse survey response).
CREATE TABLE survey_answers (
  id              SERIAL PRIMARY KEY,
  session_id      UUID NOT NULL REFERENCES survey_sessions(id),
  qid             TEXT NOT NULL,
  choice_id       TEXT,
  number_value    NUMERIC,
  text_redacted   TEXT,
  source          TEXT NOT NULL CHECK (source IN ('button','typed_mapped','text','skipped')),
  llm_confidence  NUMERIC,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, qid)                              -- one accepted answer per question
);

CREATE TABLE survey_outcomes (
  session_id  UUID PRIMARY KEY REFERENCES survey_sessions(id),
  csat        INTEGER,                                  -- recode from config/qualtrics.json
  resolved    BOOLEAN,
  sentiment   TEXT CHECK (sentiment IN ('positive','neutral','negative')),
  topics      TEXT[] NOT NULL DEFAULT '{}',
  complaint   BOOLEAN NOT NULL DEFAULT FALSE,
  escalated   BOOLEAN NOT NULL DEFAULT FALSE,
  detractor   BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE followup_cases (
  id               SERIAL PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES conversations(id),
  session_id       UUID REFERENCES survey_sessions(id),
  reason           TEXT NOT NULL,                       -- detractor | escalation:<signal>
  priority         TEXT NOT NULL CHECK (priority IN ('normal','high')),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Alerts sent for follow-up cases (email or Teams).
CREATE TABLE alerts (
  id          SERIAL PRIMARY KEY,
  case_id     INTEGER NOT NULL REFERENCES followup_cases(id),
  mode        TEXT NOT NULL CHECK (mode IN ('email','teams')),
  recipient   TEXT,
  subject     TEXT,
  body        TEXT,                                     -- redacted content only
  status      TEXT NOT NULL DEFAULT 'sent',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Webhook idempotency: Meta retries deliveries.
CREATE TABLE processed_messages (
  message_id   TEXT PRIMARY KEY,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every outbound channel message (the only sink in SIMULATION_MODE).
CREATE TABLE outbox (
  id            SERIAL PRIMARY KEY,
  channel       TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  session_id    UUID,
  payload_json  JSONB NOT NULL,
  sent          BOOLEAN NOT NULL DEFAULT FALSE,         -- true once delivered to Meta (live only)
  meta_response JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE qx_calls (
  id                 SERIAL PRIMARY KEY,
  session_id         UUID,
  endpoint           TEXT NOT NULL,
  method             TEXT,
  request_redacted   JSONB,
  status_code        INTEGER,
  response_redacted  JSONB,
  latency_ms         INTEGER,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE llm_audit (
  id                SERIAL PRIMARY KEY,
  session_id        UUID,
  qid               TEXT,
  deployment        TEXT,
  prompt_version    TEXT,
  input_redacted    TEXT,
  raw_output        TEXT,
  validated_output  JSONB,
  valid             BOOLEAN,
  attempts          INTEGER,
  latency_ms        INTEGER,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- General error/event log (outside window, dead session, unsupported question...).
CREATE TABLE event_log (
  id          SERIAL PRIMARY KEY,
  level       TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info','warn','error')),
  code        TEXT NOT NULL,
  session_id  UUID,
  conversation_id TEXT,
  details     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
