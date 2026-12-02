# CLAUDE.md — WhatsApp & Messenger Survey Bot POC (Qualtrics-driven)

Put this file at the root of an empty repository and start Claude Code there. It is the standing brief for the agent: read it fully before planning, and re-read the relevant section before each milestone.

---

## 1. Goal

Build a small, demonstrable proof of concept of a **post-conversation survey bot** that runs **inside WhatsApp and Facebook Messenger threads**, orchestrated by **n8n**. The **questions, answer choices and branching logic come from a Qualtrics survey**, taken through the **Qualtrics Survey Sessions API** (headless survey-taking). An **LLM** interprets typed answers.

It must demonstrate, end to end:

1. A simulated "agent closed the chat" event triggers a survey.
2. An eligibility decision (consent, how often surveyed, exclusions, sampling) decides whether to survey.
3. The bot opens a Qualtrics survey session and renders each Qualtrics question natively in the thread as buttons, a list or quick replies. There are no links.
4. Answers go back to Qualtrics. Qualtrics applies the survey logic and returns the next question, and the response is stored in Qualtrics.
5. Typed answers are interpreted by an LLM (mapped to a Qualtrics choice, plus sentiment, topics and a complaint flag).
6. Detractors create a follow-up case and an alert. A simple dashboard shows results.

**Key principle:** Qualtrics is the single source of truth for the question set and the logic. The bot is only a channel renderer plus an interpretation layer. Changing a question in Qualtrics must change what the bot asks, with no code change.

This POC stands in for a production design (Genesys Cloud + Dynamics 365 Customer Insights – Journeys + Qualtrics). Keep this mapping visible in the README:

| POC component | Production equivalent |
|---|---|
| `POST /survey/start` or `#end` keyword | Genesys post-flow on agent disconnect |
| `eligibility` rules in Postgres | CI-Journeys decision |
| n8n survey engine + LLM step | AI survey bot behind the Genesys Digital Bot Connector |
| Qualtrics survey + Sessions API | Qualtrics (same in production) |
| local `survey_responses` mirror | Dataverse survey response record |
| `followup_cases` table + alert | D365 follow-up case |

---

## 2. Hard rules

- **No production assets.** Use only a separate Meta test business, the WhatsApp Cloud API **test number**, a **test** Facebook Page, an app in **development mode**, and a **POC-only Qualtrics survey**. Never touch production numbers, pages, surveys or systems.
- **Synthetic data only.** Seed fake customers. Never store real customer data.
- **Secrets** live only in `.env` (git-ignored). Commit a complete `.env.example` with placeholders. Never log or commit tokens, including the Qualtrics API token.
- **Customer-facing wording.**
  - **Question and choice text** comes only from the Qualtrics survey, in the session's language.
  - **System messages** (greeting, re-ask, handover, thank-you, outside window, error) come only from `config/messages.json`, in English and French.
  - **The LLM never writes text that is sent to the customer.**
- **The LLM only classifies.** It returns strict JSON validated against a schema. If the JSON is invalid, retry once, then fall back to "unclassified". Use temperature 0.
- **Redact before the LLM.** Remove phone numbers, emails, card-like numbers (13–19 digits) and account-like numbers before any text reaches the model. Send the **original** text to Qualtrics only for text-entry questions, and send the **redacted** version if `QX_SEND_REDACTED_TEXT=true` (default true).
- **Never truncate silently.** If a Qualtrics choice label is longer than the channel limit, or the question type is unsupported, fail the survey inspection (section 5.3). Use a configured short-label override only if one exists.
- **Don't guess API shapes.** Before writing the Qualtrics adapter, read the current Qualtrics API documentation for **Survey Sessions** (start a session, fetch the current page, update a session, delete a session). Then capture real request and response pairs against the POC survey (milestone M2). Build fixtures and code from those captures. The same goes for Meta: use the `GRAPH_API_VERSION` env var and check the current Meta docs.
- **Idempotency.** Meta retries webhooks. Dedupe on the inbound message ID, return HTTP 200 fast, and do the work after acknowledging. Never send the same answer to Qualtrics twice.
- **Verify Meta signatures** (`X-Hub-Signature-256`, HMAC-SHA256 with the app secret) on every POST webhook, except in local `SIMULATION_MODE` with fixture payloads.
- **Stop and ask the human** before any step in section 6 (human-only steps), and whenever a Meta, Qualtrics or Azure console action is needed.
- Work in milestones (section 9). At the end of each one: run the tests, update the README, commit, and report.

---

## 3. Target architecture

```
Tester phone (WhatsApp / Messenger)
        │  messages, button taps
        ▼
Meta Graph API ──webhook──► n8n (public HTTPS via tunnel)
                               ├─ WF-WA-IN   WhatsApp inbound (verify + normalise)
                               ├─ WF-MS-IN   Messenger inbound (verify + normalise)
                               ├─ WF-START   POST /survey/start  (simulated agent close)
                               ├─ WF-ENGINE  session orchestration (Qualtrics-driven)
                               ├─ WF-QX      Qualtrics adapter (Sessions API) ───► Qualtrics
                               ├─ WF-LLM     classify typed answers (Azure OpenAI)
                               ├─ WF-SEND    channel adapter (WhatsApp | Messenger | outbox)
                               ├─ WF-FOLLOW  detractor case + alert
                               └─ WF-DASH    GET /dashboard (HTML)
                                     │
                                     ▼
                                Postgres (sessions, mirror of answers, cases, audit)
```

Runtime: `docker compose` with **n8n**, **Postgres**, a **tunnel** (cloudflared or ngrok), and in simulation a **mock Qualtrics** service that replays captured Sessions API responses.

---

## 4. Repository layout to create

```
/
├─ CLAUDE.md
├─ README.md                 # setup, demo script, production mapping
├─ .env.example
├─ docker-compose.yml        # n8n, postgres, tunnel, mock-qualtrics (profile: sim)
├─ config/
│  ├─ messages.json          # system messages only, EN + FR
│  ├─ qualtrics.json         # survey id ref, embedded data mapping, label overrides, recodes
│  └─ eligibility.json       # sampling %, frequency window days, exclusion flags
├─ db/
│  ├─ schema.sql
│  └─ seed.sql
├─ lib/                      # pure JS, unit-tested, injected into n8n Code nodes
│  ├─ normalise.js           # Meta payload -> common event
│  ├─ qxMap.js               # Qualtrics question JSON -> message spec; answer -> session update body
│  ├─ engine.js              # (session, event, qxPage) -> {nextSession, actions}
│  ├─ eligibility.js
│  ├─ render.js              # message spec -> WhatsApp / Messenger payload
│  ├─ redact.js
│  └─ llmSchema.js
├─ workflows/                # n8n workflow JSON (generated, committed)
├─ scripts/
│  ├─ qx-capture.js          # runs a real session against the POC survey; saves redacted fixtures
│  ├─ qx-inspect.js          # checks the survey is bot-ready (section 5.3); exit 1 on failure
│  ├─ mock-qualtrics.js      # serves recorded Sessions API responses for simulation
│  ├─ build-workflows.js     # inlines lib/*.js into Code nodes of workflow templates
│  ├─ deploy-workflows.js    # create/update via n8n public API (X-N8N-API-KEY)
│  ├─ end-chat.sh            # curl POST /survey/start for a tester
│  └─ simulate.js            # posts signed Meta fixtures to local webhooks, asserts results
├─ test/
│  ├─ fixtures/meta/         # WhatsApp + Messenger webhook payloads
│  ├─ fixtures/qualtrics/    # captured Sessions API request/response pairs (redacted)
│  └─ *.test.js
└─ docs/
   ├─ qualtrics-survey-spec.md   # the POC survey, exactly as built in Qualtrics
   └─ demo-script.md
```

**Pattern:** keep all logic in `lib/` as pure functions with unit tests. `build-workflows.js` inlines them into n8n Code nodes, so the tested code is exactly what runs. n8n nodes handle I/O only: webhooks, HTTP to Meta, Qualtrics and Azure, Postgres, email.

---

## 5. Functional specification

### 5.1 Common event (output of `normalise.js`)
```json
{ "channel": "whatsapp|messenger", "userId": "<wa_id|psid>", "messageId": "...",
  "type": "button|text|other", "payload": "qx|<sessionId>|<QID>|<choiceId>", "text": "...", "ts": 0 }
```
- WhatsApp: `entry[].changes[].value.messages[]`. Button taps arrive under `interactive.button_reply.id` or `interactive.list_reply.id`; text under `text.body`. Ignore status callbacks.
- Messenger: `entry[].messaging[]`. Quick replies arrive under `message.quick_reply.payload`; text under `message.text`; postbacks under `postback.payload`. Ignore echoes, deliveries and reads.
- Button and quick-reply IDs encode the local session ID, the Qualtrics question ID and the Qualtrics choice ID, so a tap maps straight to a Qualtrics answer.

### 5.2 The POC Qualtrics survey (`docs/qualtrics-survey-spec.md`)
The human builds this survey in Qualtrics, or the agent creates it through the Qualtrics API **only after the human approves**. It must be bot-ready:

| QID (example) | Question (EN) | Type | Choices | Display logic |
|---|---|---|---|---|
| Q1 CSAT | How was your experience today? | Multiple choice, single answer | Good / Okay / Poor (recode 3/2/1) | Always |
| Q2 Resolved | Was your issue resolved? | Multiple choice, single answer | Yes / No | Always |
| Q3 Probe | Sorry about that. What went wrong? | Text entry, not forced | — | Q1 = Poor **or** Q2 = No |
| Q4 Comment | What could we have done better? You can skip this. | Text entry, not forced | — | Otherwise |

Rules:
- One question per page (a page break between every question).
- French translation added in Qualtrics (language code `FR`).
- Embedded data declared at the top of the Survey Flow: `conversationId`, `channel`, `agent`, `queue`, `caseId`, `language`, `botVersion`.
- Choice labels at most 20 characters.
- The detractor probe (Q3) is driven by **Qualtrics display logic, not bot code**. This shows that the logic lives in Qualtrics.

Optional extra question for testing: **Q5 NPS** (0–10), used only to prove the WhatsApp typed-number fallback. Disabled by default.

### 5.3 Survey inspection (`scripts/qx-inspect.js`)
Run it before any live test, and in CI against the captured survey definition. It **fails** when:
- a question type is not in the supported list below
- a choice label is over 20 characters with no override in `config/qualtrics.json`
- a page contains more than one question
- a required embedded data field is missing from the survey flow
- the survey is inactive

It prints a readable report showing, per question: type, how it will render per channel, label lengths, and translation present (yes/no).

### 5.4 Qualtrics question type mapping (`qxMap.js`)

| Qualtrics type | WhatsApp | Messenger |
|---|---|---|
| Multiple choice, single answer, 1–3 choices | Reply buttons | Quick replies |
| Multiple choice, single answer, 4–10 choices | List message | Quick replies |
| Multiple choice, single answer, 11–13 choices | Not supported → inspection fails | Quick replies |
| NPS (11 options) | Text prompt "Reply with a number from 0 to 10", validated; LLM maps words to a number | Quick replies 0–10 |
| Text entry (single line or essay) | Free text, plus a Skip button if not forced | Free text, plus a Skip quick reply if not forced |
| Descriptive text | Plain message, then advance automatically | Plain message, then advance automatically |
| Anything else (matrix, slider, rank order, multi-select, file upload, etc.) | Not supported → inspection fails; at runtime close the session and log an error | Same |

Channel limits enforced in `render.js`:
- WhatsApp: at most 3 reply buttons; list at most 10 rows; button titles at most 20 characters; list row titles at most 24 characters.
- Messenger: at most 13 quick replies, titles at most 20 characters.
- If a limit is exceeded, throw in tests. Never truncate.

### 5.5 Triggers and eligibility
- `POST /survey/start` with body `{channel, userId, conversationId, agent, queue, caseId, language}` simulates the agent closing the chat.
- **Demo shortcut:** a tester sending `#end` closes that conversation.
- **24-hour rule:** send only inside the customer-service window. If the last inbound message is older than 24 hours, log "outside window" and don't start a session.
- **Eligibility** (`eligibility.js`, the stand-in for CI-Journeys): survey only if all of these hold:
  - consent is true
  - not surveyed within `frequency_window_days` (default 30; set 0 for demos)
  - no exclusion flag
  - inside `sampling_percent`, using a deterministic hash of the conversation ID
- Record every decision with a reason code. If there's no decision, don't survey.

### 5.6 Session orchestration (`engine.js` + `WF-QX`)
1. **Start:** call Qualtrics "start a session" for `QUALTRICS_SURVEY_ID`, with the language and the embedded data from the start request. Store the Qualtrics session ID in `survey_sessions.qx_session_id`.
2. **Render:** take the question(s) on the returned page and convert them to a message spec with `qxMap.js`. Send the question through `WF-SEND`, after a short greeting from `messages.json` for the first question only.
3. **Answer:**
   - **Button tap:** build the Qualtrics update body from the encoded choice ID.
   - **Typed reply on a choice or NPS question:** send it to the LLM with the question's **actual Qualtrics choices** as the allowed values. Accept the mapping if `confidence >= 0.7`; otherwise re-ask once using `messages.json`, then mark the question unanswered and advance only if it isn't forced.
   - **Text entry:** redact, then submit.
   - **Skip:** advance without an answer, only if the question isn't forced.
4. **Advance:** call Qualtrics "update session" with the answer and advance to the next page. Render whatever comes back. Qualtrics display logic decides whether Q3 or Q4 appears.
5. **Validation errors** from Qualtrics (e.g. a forced response): re-ask the same question with the `messages.json` re-ask text.
6. **Done:** when Qualtrics reports the survey is complete, send the thank-you. For detractors, use the "a member of our team will contact you" variant. Write the local mirror row and store the Qualtrics response ID if the API returns one.
7. **Escalation:** if the LLM flags a complaint or fraud signal, or the customer types "agent", "complaint" or "human":
   - stop the survey and **close** the Qualtrics session so the partial response is saved
   - send the fixed handover message
   - create a `high` priority follow-up case
8. **Turn cap and expiry:** 8 inbound messages, or 30 minutes of inactivity, closes the Qualtrics session (partial response saved) with status `abandoned`.
9. **Dead session:** if Qualtrics rejects the session (expired or not found), apologise using `messages.json`, log the error, and don't restart automatically.

Also find out in M2 whether embedded data can be updated mid-session (for example `escalated=true`). If it can't, keep escalation flags only in the local mirror and document it.

### 5.7 LLM classification (`WF-LLM`)
- **Input:** the redacted text, the Qualtrics question text and type, and the allowed values (the question's choice IDs and labels, or 0–10 for NPS).
- **Output**, validated against `llmSchema.js`:
```json
{ "mapped_choice_id": "<choiceId>|null", "mapped_number": null, "confidence": 0.0,
  "sentiment": "positive|neutral|negative", "topics": ["wait_time"],
  "complaint": false, "fraud_signal": false, "vulnerability": false }
```
- **Topics** (closed set): `wait_time`, `agent_knowledge`, `resolution`, `process`, `digital_channels`, `fees`, `other`.
- Also classify every text-entry answer, for sentiment, topics and escalation flags only.
- Log every call in `llm_audit`: deployment, prompt version, redacted input, raw output, validated output, latency.
- **Provider:** Azure OpenAI through the HTTP Request node. Keep it swappable behind one sub-workflow.
- **Note:** Qualtrics' own AI "Conversational Feedback" follow-ups may not work in headless sessions. Check in M2 and report. Don't depend on it.

### 5.8 Storage (`db/schema.sql`)
- `customers` (`id`, `channel`, `user_id`, `name`, `language`, `consent_service_feedback`, `last_surveyed_at`, `open_complaint`, `fraud_case`, `vulnerable`)
- `conversations` (`id`, `channel`, `user_id`, `agent`, `queue`, `case_id`, `last_inbound_at`, `closed_at`)
- `survey_decisions` (`conversation_id`, `eligible`, `reason`, `decided_at`)
- `survey_sessions` (`id`, `conversation_id`, `channel`, `user_id`, `qx_survey_id`, `qx_session_id`, `qx_response_id`, `current_qid`, `status`, `turns`, `reasks`, `started_at`, `updated_at`)
- `survey_answers` (`session_id`, `qid`, `choice_id`, `number_value`, `text_redacted`, `source`, `llm_confidence`, `created_at`), where `source` is `button | typed_mapped | text | skipped`. This is the local mirror.
- `survey_outcomes` (`session_id`, `csat`, `resolved`, `sentiment`, `topics`, `complaint`, `escalated`, `detractor`)
- `followup_cases` (`id`, `conversation_id`, `reason`, `priority`, `status`, `created_at`)
- `processed_messages` (`message_id` PK, `received_at`)
- `outbox` (`id`, `channel`, `user_id`, `payload_json`, `created_at`)
- `qx_calls` (`id`, `session_id`, `endpoint`, `request_redacted`, `status_code`, `response_redacted`, `latency_ms`, `created_at`)
- `llm_audit`

CSAT and resolved values are derived through the recodes in `config/qualtrics.json`, never by matching label text.

### 5.9 Follow-up (`WF-FOLLOW`)
For a detractor (CSAT recode 1, or resolved = No) or an escalation: insert a `followup_cases` row and send an email or Teams alert. The alert includes the conversation ID, the Qualtrics response ID if known, scores, topics and the redacted comment.

### 5.10 Dashboard (`WF-DASH`)
`GET /dashboard`, one self-contained HTML page with basic auth, showing:
- surveys offered, started, completed, abandoned and escalated
- CSAT distribution and resolved %
- top topics
- the share of answers given by button versus typed
- the latest 10 sessions with their Qualtrics response IDs
- open follow-up cases

---

## 6. Human-only steps (ask the human, then wait)

The agent must give exact, numbered instructions and wait for confirmation and values pasted into `.env`:

1. Create a Meta developer app (type: Business) under a **test** Meta business account.
2. Add **WhatsApp**: note the test phone number ID and the access token, and add the tester phone numbers.
3. Create a **test Facebook Page**, add **Messenger**, generate a Page access token, and give testers a role on the app.
4. Copy the **App Secret** and choose a **webhook verify token**.
5. Once the tunnel URL exists, set the webhook URLs:
   - WhatsApp: subscribe `messages`.
   - Messenger: subscribe `messages` and `messaging_postbacks`.
6. **Qualtrics:**
   - Confirm the account has **API access**.
   - Generate an **API token** (Account Settings → Qualtrics IDs) and note the **datacenter ID**.
   - Build and **activate** the POC survey per `docs/qualtrics-survey-spec.md`, or approve the agent creating it through the API.
   - Provide the survey ID.
7. Create the Azure OpenAI resource and deployment, and provide the endpoint, key, deployment name and API version.
8. Create an n8n API key, and provide SMTP or Teams webhook details for alerts.

---

## 7. Environment variables (`.env.example`)

```
# Runtime
N8N_HOST=localhost
N8N_PORT=5678
N8N_API_KEY=
WEBHOOK_PUBLIC_URL=
SIMULATION_MODE=true            # true = no Meta calls (outbox) and mock Qualtrics
TIMEZONE=Indian/Mauritius

# Postgres
POSTGRES_USER=survey
POSTGRES_PASSWORD=
POSTGRES_DB=survey

# Meta
GRAPH_API_VERSION=              # check current version in Meta docs
META_APP_SECRET=
META_VERIFY_TOKEN=
WA_PHONE_NUMBER_ID=
WA_ACCESS_TOKEN=
MS_PAGE_ACCESS_TOKEN=
TESTER_WA_IDS=
TESTER_PSIDS=

# Qualtrics
QUALTRICS_DATACENTER=           # e.g. the datacenter ID shown in Account Settings
QUALTRICS_API_TOKEN=
QUALTRICS_SURVEY_ID=
QUALTRICS_BASE_URL=             # derived from datacenter unless overridden; mock URL in simulation
QX_SEND_REDACTED_TEXT=true
QX_DEFAULT_LANGUAGE=EN

# Azure OpenAI
AZURE_OPENAI_ENDPOINT=
AZURE_OPENAI_API_KEY=
AZURE_OPENAI_DEPLOYMENT=
AZURE_OPENAI_API_VERSION=

# Alerts
ALERT_MODE=email                # email | teams
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASS=
ALERT_TO=
TEAMS_WEBHOOK_URL=

# Dashboard
DASH_USER=
DASH_PASS=
```

---

## 8. Testing requirements

**Unit tests** for every `lib/` module, including:
- Meta fixtures: button tap, list reply, quick reply, text, status and echo ignored
- `qxMap.js` against captured Qualtrics fixtures: each supported type renders correctly per channel; unsupported types are rejected; label limits and overrides; language selection
- engine transitions: start, answer, validation error and re-ask, display-logic branch, done, escalation, turn cap, expiry, dead session
- eligibility reason codes
- redaction
- LLM schema validation and confidence threshold

**`scripts/qx-inspect.js`** passes against the POC survey and fails against a deliberately broken fixture (a matrix question and a long label).

**`scripts/simulate.js`** runs these scenarios with `SIMULATION_MODE=true`, using mock Qualtrics and asserting on `outbox`, `qx_calls` and the database:
1. Happy path: Good, Yes, comment → Q4 shown, not Q3.
2. Detractor: Poor → Qualtrics returns Q3 (display logic) → case created, alert sent.
3. Typed answers: "it was alright I guess" → mapped to the Okay choice ID.
4. Low-confidence typed answer → one re-ask, then a valid tap.
5. Escalation: "someone took money from my account" → session closed, partial saved, handover sent, high-priority case created.
6. Not eligible: no consent → no Qualtrics call, decision logged.
7. Duplicate webhook delivery → one Qualtrics update only.
8. Outside the 24-hour window → no session.
9. Qualtrics session expired → apology, error logged.
10. Messenger run of scenario 1 → quick replies rendered.

**Live test checklist** in the README: real devices, `SIMULATION_MODE=false`, and confirming each response appears in Qualtrics with its embedded data.

---

## 9. Milestones and acceptance criteria

| # | Milestone | Done when |
|---|---|---|
| M0 | Plan | Agent restates scope, lists assumptions and human steps, proposes an order of work. Human approves. |
| M1 | Scaffold | Repo layout, docker compose running, schema and seed applied, `.env.example` complete. |
| M2 | Qualtrics discovery | Current Sessions API docs read. `qx-capture.js` runs real sessions against the POC survey (both branches, EN and FR) and saves redacted fixtures. `qx-inspect.js` passes. Findings reported: mid-session embedded data updates, the response ID on completion, Conversational Feedback in headless mode, error shapes. |
| M3 | Core logic | All `lib/` modules with passing unit tests built on the M2 fixtures. |
| M4 | Workflows in simulation | Workflows built and deployed via the n8n API; all 10 simulation scenarios pass against mock Qualtrics. |
| M5 | Live WhatsApp | A real tester completes the happy and detractor paths; the responses appear in Qualtrics with embedded data. |
| M6 | Live Messenger | Same on Messenger with quick replies. |
| M7 | Dashboard and demo | Dashboard live. `docs/demo-script.md` includes a live edit of a question in Qualtrics that the bot picks up with no code change. README with the production mapping. Final report. |

**Stretch, only after M7 and if the human asks:**
- WhatsApp Flows rendering of a Qualtrics page.
- Messenger Customer Feedback Template for the CSAT question (Meta labels it in development).
- One approved WhatsApp utility template to demo surveying after the 24-hour window.

---

## 10. Known risks to watch and report

- **Thin Sessions API docs:** rely on M2 captures, not assumptions.
- **Unsupported question types:** the inspector must catch them before any live test.
- **Licence:** confirm the Qualtrics licence includes API access, and record any rate limits seen.
- **No web resume:** a headless session can't be continued through a normal survey link, so don't design any link fallback.
- **Qualtrics AI follow-ups** may be unavailable in headless sessions. Don't depend on them.
- **Data location:** the comment text sent to Qualtrics is stored in Qualtrics' datacenter, which is why redaction is on by default.

---

## 11. Reporting style

After each milestone, report in five bullets or fewer:
- what was built
- how it was verified (commands and test results)
- what's blocked or needs the human
- risks noticed
- the next step

Comment code where Meta, Qualtrics or n8n behaviour is non-obvious, with links to the official docs you relied on.
