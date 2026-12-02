# Qualtrics Survey Sessions API: notes

These are pre-capture findings from the public docs, read on 2026-12-02. **M2 captures override everything here.** Docs: https://developer-docs.qualtrics.com/docs/public-api/sessions/survey-taking-apis/ (`api.qualtrics.com` redirects there).

## Two session APIs exist

| | Survey Taking API ("Sessions", v1) | Survey Sessions API V2 |
|---|---|---|
| Base path | `/surveys/{surveyId}/sessions` | `/surveys/{surveyId}/sessions-v2` |
| Question types | Multiple choice, text entry, NPS (+ descriptive block) | Also matrix, form, slider, rank order, constant sum |
| Docs detail | Endpoints + `CurrentSessionPage` schema | Endpoints only (bodies not rendered) |

**Plan:** use **v1**. Its supported types match the bot's supported list exactly. M2 also captures one v2 session for comparison, and the choice is confirmed from the captures.

## v1 endpoints (relative to `https://{datacenter}.qualtrics.com/API/v3`)

> The docs show paths relative to the base URL without `/API/v3`. The conventional v3 prefix is assumed and must be **confirmed in M2**.

| Action | Method + path | Documented behaviour |
|---|---|---|
| Start | `POST /surveys/{surveyId}/sessions` | 201 created; 400 if the survey is incompatible, inactive, not started or expired; 404 if no such survey. 10 s timeout |
| Current page | `GET /surveys/{surveyId}/sessions/{sessionId}` | 200 in progress; 404 if no such survey or session |
| Update | `POST /surveys/{surveyId}/sessions/{sessionId}` | Body has `advance` **or** `close` (both together = error). 200 returns the latest session state |
| Delete | `DELETE /surveys/{surveyId}/sessions/{sessionId}` | **Deletes without saving a response.** Never use it for escalation or abandonment |

Auth header: `X-API-TOKEN`. Rate limit: 3000 requests/min per brand. API timeout: 5 s (10 s for session create and delete).

## `CurrentSessionPage` (documented schema)

```
sessionId     "FS_…"
embeddedData  { key: string }
questions     [ { questionId: "QID1", type: "mc"|"te"|"db", display: "<text>",
                  choices: [ { choiceId: "1", display: "<label>", textual: bool } ],
                  options: { multiSelect: bool, columnLabels: [...] } } ]
responses     { QID: mcResponse | teResponse }
done          false | "<end of survey message>"
```

## Unknown until captured (M2 checklist)

- [ ] Request body for **start**: field names for `language` and `embeddedData`
- [ ] Request body for **update**: the responses wrapper, MC/TE formats (`mcExplicitResponse` / `teResponse`), skip semantics
- [ ] How **NPS** appears (the documented type list has only db/mc/te)
- [ ] **forceResponse**: where it's flagged, and the validation-error body
- [ ] Does **close** save a partial response? Is a `responseId` returned on completion or close?
- [ ] Can **embedded data** be updated mid-session?
- [ ] **Language**: is FR text returned when the session starts with `FR`?
- [ ] **Error shape** (`meta.httpStatus`, `meta.error.errorMessage` / `errorCode`) for not-found and expired sessions
- [ ] Do Conversational Feedback (AI follow-ups) appear in headless sessions?
- [ ] Survey definition endpoints for the inspector: `GET /survey-definitions/{id}` (+ `/flow`, `/questions`), `GET /surveys/{id}/languages`, and where the active status appears
