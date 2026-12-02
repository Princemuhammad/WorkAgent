# POC Qualtrics survey: build sheet

This is the survey **exactly as it must exist in Qualtrics**. The bot reads everything from it at runtime (question text, choices, translations, display logic). `scripts/qx-inspect.js` checks the live survey against the rules at the end of this page.

> Use a **POC-only** survey in a **non-production** project. Never point the bot at a production survey.

Qualtrics menu names change from time to time. If a label below doesn't match your screen, look for the closest equivalent and note it so this page can be corrected.

---

## 1. Create the project

1. **Create project** → **Survey** → **From scratch**.
2. Name: `POC – Chat survey bot`. Don't put it in a shared production folder.
3. Delete the default sample question if there is one.

## 2. Questions

Every question goes on **its own page**. Either put each question in its own block, or add a **page break** between every question. The bot renders one question per message, so a page with two questions fails inspection.

### Q1: CSAT
| Setting | Value |
|---|---|
| Type | Multiple choice |
| Answers | **Allow one answer** (single answer), vertical |
| Text (EN) | `How was your experience today?` |
| Choices (EN), in this order | `Good`, `Okay`, `Poor` |
| Recode values | Good = **3**, Okay = **2**, Poor = **1** (question → *Recode values* → tick *Recode values*) |
| Response requirements | **Force response: ON** |
| Display logic | none (always shown) |

### Q2: Resolved
| Setting | Value |
|---|---|
| Type | Multiple choice, allow one answer |
| Text (EN) | `Was your issue resolved?` |
| Choices (EN), in this order | `Yes`, `No` |
| Recode values | Yes = **1**, No = **0** |
| Response requirements | **Force response: ON** |
| Display logic | none |

### Q3: Detractor probe
| Setting | Value |
|---|---|
| Type | Text entry, **single line** or **essay** (either is fine) |
| Text (EN) | `Sorry about that. What went wrong?` |
| Response requirements | **Force response: OFF**, Request response: OFF |
| Display logic | Show if **Q1 – Poor – Is Selected** **OR** **Q2 – No – Is Selected** |

### Q4: Comment
| Setting | Value |
|---|---|
| Type | Text entry (single line or essay) |
| Text (EN) | `What could we have done better? You can skip this.` |
| Response requirements | **Force response: OFF**, Request response: OFF |
| Display logic | Show if **Q1 – Poor – Is Not Selected** **AND** **Q2 – No – Is Not Selected** |

The Q3/Q4 split must come from **Qualtrics display logic**, not bot code. That's how the demo proves the logic lives in Qualtrics.

### Q5: NPS (optional, leave it out for now)
Only add it later, to test the WhatsApp typed-number fallback: a **Net Promoter Score** question, 0–10, text `How likely are you to recommend us to a friend?`. Leave it out of the first build.

### Question settings to avoid
Don't use: matrix, slider, rank order, multi-select ("allow multiple answers"), file upload, "Other – please specify" text boxes on choices, carousel, or Conversational Feedback / AI follow-up options. The inspector rejects anything it can't render natively.

**Choice labels must be 20 characters or fewer** in every language. That's the WhatsApp button limit, and the bot never truncates.

## 3. Survey flow: embedded data

1. Open **Survey flow**.
2. **Add a new element here** → **Embedded data**, and **move it to the very top** of the flow, above the question block(s).
3. Add these fields exactly as written (case-sensitive) and leave each value **empty** ("Value will be set from panel or URL"):

```
conversationId
channel
agent
queue
caseId
language
botVersion
```

4. **Apply** / save the flow.

The bot sends these values when it starts each session, so every response in Qualtrics can be traced back to the conversation.

## 4. French translation

1. **Tools** → **Translate survey** (in some editors: *Survey options → Translations*).
2. **Add language** → **French** (code **`FR`**). Don't use FR-CA.
3. Translate every question and every choice:

| | EN | FR |
|---|---|---|
| Q1 | How was your experience today? | Comment s'est passée votre expérience aujourd'hui ? |
| Q1 choices | Good / Okay / Poor | Bien / Moyen / Mauvais |
| Q2 | Was your issue resolved? | Votre problème a-t-il été résolu ? |
| Q2 choices | Yes / No | Oui / Non |
| Q3 | Sorry about that. What went wrong? | Désolé. Qu'est-ce qui n'a pas fonctionné ? |
| Q4 | What could we have done better? You can skip this. | Qu'aurions-nous pu mieux faire ? Vous pouvez passer cette question. |

4. Leave the **end-of-survey message** at the default. The bot sends its own thank-you from `config/messages.json`.

## 5. Survey options

- **Back button:** off.
- **Partial / incomplete responses:** keep the default that **records** in-progress responses (Survey options → Responses → incomplete survey responses: *record*). The bot closes sessions to save partial answers on escalation, turn cap or inactivity.
- **Prevent multiple submissions / bot detection / RelevantID:** off. They don't apply to headless sessions and may block them.
- Don't add a **quota**, **authenticator** or **end-of-survey redirect**.

## 6. Publish and hand over

1. **Publish** the survey so it's **active**. An inactive survey fails inspection.
2. Paste these into your local `.env`, **not into chat**:
   - `QUALTRICS_SURVEY_ID`: the `SV_…` ID (Account Settings → *Qualtrics IDs*, or in the survey URL)
   - `QUALTRICS_DATACENTER`: the datacenter ID on the same page (e.g. `fra1`, `iad1`, `co1`)
   - `QUALTRICS_API_TOKEN`: *Account Settings → Qualtrics IDs → API → Generate token*. If there's no API section, the licence lacks API access; tell the agent.
3. Tell the agent it's done.

---

## Rules checked by `scripts/qx-inspect.js`

| Rule | Fails when |
|---|---|
| Supported types only | Any question is not single-answer multiple choice, NPS, text entry, or descriptive text |
| One question per page | A page/block holds more than one displayed question |
| Label length | A choice label is over 20 characters, in any language, with no override in `config/qualtrics.json` |
| Embedded data | Any of the 7 fields above is missing from the survey flow |
| Active | The survey is not active / published |
| Translation | Reported per question (FR present yes/no). Missing FR is a warning, not a failure |

## Expected internal IDs (confirmed in M2)

Qualtrics shows `Q1`…`Q4` as export tags, but the API uses internal IDs such as `QID1` and choice IDs `1`, `2`, `3`. If you delete and recreate questions, the internal IDs change. That's fine: M2 records the real IDs in `config/qualtrics.json` (`roles.csat.qid`, `roles.resolved.qid`).
