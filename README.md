# WhatsApp & Messenger survey bot (POC)

A post-conversation survey that runs **inside WhatsApp and Messenger threads**, orchestrated by **n8n**. The **questions, choices and branching come from a Qualtrics survey**, taken headlessly through the Qualtrics **Survey Sessions API**. An LLM (Azure OpenAI) only **classifies** typed replies; it never writes text sent to customers.

Qualtrics is the single source of truth. Editing a question in Qualtrics changes what the bot asks, with no code change.

The standing brief for this project is [`CLAUDE.md`](CLAUDE.md).

## Production mapping

| POC component | Production equivalent |
|---|---|
| `POST /survey/start` or `#end` keyword | Genesys post-flow on agent disconnect |
| `eligibility` rules (`config/eligibility.json` + Postgres customer flags) | CI-Journeys decision |
| n8n survey engine + LLM step | AI survey bot behind the Genesys Digital Bot Connector |
| Qualtrics survey + Sessions API | Qualtrics (same in production) |
| local `survey_answers` / `survey_outcomes` mirror | Dataverse survey response record |
| `followup_cases` table + alert | D365 follow-up case |

## Status

| # | Milestone | Status |
|---|---|---|
| M0 | Plan | ✅ approved |
| M1 | Scaffold | ✅ compose stack, schema, seed, config |
| M2 | Qualtrics discovery | ⏳ waiting on Qualtrics survey + API token |
| M3 | Core logic (`lib/`) | 🟡 M3a done (normalise, redact, eligibility, render, llmSchema: 47 tests); qxMap + engine wait on M2 |
| M4 | Workflows in simulation | ⏳ |
| M5 | Live WhatsApp | ⏳ |
| M6 | Live Messenger | ⏳ |
| M7 | Dashboard and demo | ⏳ |

## Quick start (simulation)

Needs Docker with Compose v2 and Node 22+.

```bash
cp .env.example .env
# fill in at least: POSTGRES_PASSWORD, N8N_ENCRYPTION_KEY (any long random strings)
# for simulation also set:
#   QUALTRICS_BASE_URL=http://mock-qualtrics:8080
#   SMTP_HOST=mailpit  SMTP_PORT=1025

docker compose --profile sim up -d
```

| Service | URL | Notes |
|---|---|---|
| n8n | http://localhost:5678 | create the owner account on first visit, then an API key (Settings → n8n API) |
| Postgres | localhost:5432 | bot tables in `survey`, n8n's own data in `n8n` |
| mock Qualtrics | http://localhost:8080/health | replays captured Sessions API responses (from M3b) |
| Mailpit | http://localhost:8025 | catches alert emails in simulation |

Reset the bot tables and synthetic seed (leaves n8n alone): `npm run db:reset`.

Postgres applies `db/schema.sql` and `db/seed.sql` automatically, **only on an empty volume**. After schema changes, run `npm run db:reset` or `docker compose down -v`.

## Live mode

```bash
docker compose --profile live up -d
docker compose logs tunnel | grep trycloudflare.com   # public URL
```

Put the URL in `WEBHOOK_PUBLIC_URL`, set `SIMULATION_MODE=false`, restart n8n (`docker compose up -d n8n`), then register the webhook URLs in the Meta app. The quick-tunnel URL changes on every restart. Run live mode on a machine that stays up: your laptop or a small VM, not a short-lived cloud sandbox.

## Repository layout

```
config/      system messages (EN/FR), Qualtrics mapping, eligibility, engine limits
db/          schema + synthetic seed
lib/         pure, unit-tested logic inlined into n8n Code nodes
workflows/   generated n8n workflow JSON (templates/ = sources)
scripts/     capture, inspect, mock, build/deploy workflows, simulate
test/        unit tests + Meta and Qualtrics fixtures
docs/        Qualtrics survey build sheet, demo script
```

## Configuration notes

- `config/engine.json` is an addition to the original layout. It holds session limits (turn cap 8, inactivity 30 min, one re-ask, LLM confidence 0.7, escalation keywords).
- `config/qualtrics.json` → `roles` maps Qualtrics internal question IDs to CSAT/resolved and holds the recodes. Scores are never derived from label text. The QIDs are placeholders until M2 confirms them.
- Every `.env` value is passed into the n8n container so workflows can read `$env`. Treat the n8n container as holding secrets.

## Live test checklist

_Filled in at M5/M6._

## Survey

Build the Qualtrics survey by hand from [`docs/qualtrics-survey-spec.md`](docs/qualtrics-survey-spec.md). API findings so far: [`docs/qualtrics-api-notes.md`](docs/qualtrics-api-notes.md).
