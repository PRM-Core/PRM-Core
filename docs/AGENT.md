# PRM_Agent — design

The agent the website promises, specified against the code that exists.
Three sentences from the landing page are the contract:

> Our agent reads how every patient responds, finds who needs attention, and
> prepares the message and a brief for your team. You approve.

> Patient data never leaves your walls.

> Routine messages run on your rules. New campaigns wait for your approval.

Everything below follows from taking those three literally.

**Status.** Since 1.67.0 the foundation is in the product: `PRM_AI_MODE`
(section 2), the local adapter with its egress guard, the pseudonymisation
layer in front of every prompt builder (section 3), the boundary check in the
daily security report, and the tests of section 8. Since 1.68.0 the signals
layer runs nightly (`src/lib/agent/`): the measures of section 5, a no-show
risk per upcoming visit with its factors, and a dashboard card that shows
them. Since 1.69.0 the agent also recommends and prepares (section 4):
rules over the signals become findings on the supervisor's panel, audiences
become campaign drafts that a person approves or rejects, the "who needs
attention" counts are call lists for the front desk, and a leadership brief
is built from a template — all without a language model. Since 1.70.0 the
language layer sits on top (`language.ts`, `language.server.ts`): a model
inside the perimeter polishes the brief and writes draft texts from the
facts, and its output is accepted only when it keeps every number of the
template and follows the draft rules — otherwise the template stands. Since
1.71.0 inbound messages are triaged (`triage.ts`, `triage.server.ts`):
urgency, topic and owner from rules for every message, and from a model
inside the perimeter when one is in reach, accepted only within the three
vocabularies. Since 2.0.0 there is no external provider at all, and the
agent's development is governed by directions (section 11): it proposes,
the administrator enables.

## 1. Where intelligence runs

The agent has three layers. Two of them need no model at all, and the third
runs inside the clinic's perimeter by default.

| Layer                     | What it does                                                                 | Where it runs                                                                                                              | Needs a model? |
| ------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------- |
| **Rules** (PRM Engine)    | reminders, follow-ups, recalls on the clinic's rules                         | the installation                                                                                                           | no             |
| **Signals & predictions** | reads replies, visits, no-shows; scores risk; finds who needs attention      | the installation, in TypeScript over the installation's own database                                                       | no             |
| **Language**              | writes the draft, the brief, the reply suggestion; explains a recommendation | a model endpoint **inside the perimeter** — the only place it can run; the product has no adapter for an external provider | yes            |

The consequence that matters for the product: **"Analyzes" and "Draws
conclusions" on the website are the signals layer, not the language model.**
Who is drifting, who is due for a recall, where no-shows went up — these are
counts, rates and a small scoring model over data the installation already
holds. They work with the AI switched off, and they are the same whether the
clinic runs a local model or none. The language layer only puts words on top.

## 2. The data boundary — `PRM_AI_MODE`

One setting decides where the language layer may send text:

| Mode                                         | Behaviour                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `off`                                        | No model calls at all. Signals, predictions, recommendations, call lists and the weekly brief still work — the brief is generated from a template, in plain language, from the numbers.                                                                                                                                                         |
| `local` (default when a model is configured) | Model calls go only to an **OpenAI-compatible endpoint whose host is loopback, a private network address (RFC 1918 / ULA) or an explicit allowlist** (`PRM_AI_LOCAL_URL`, `PRM_AI_EGRESS_ALLOW`). Any other host is refused by the client, not by convention. Ollama, vLLM, LM Studio, llama.cpp and a GPU box in the clinic's VPC all qualify. |

For a clinic there is no third mode. Until 1.71.0 a `hosted` mode could send
pseudonymised prompts to a cloud provider; 2.0.0 removed the adapters, so
nothing a clinic can configure sends text outside the perimeter. A `hosted`
left in an older `.env` is read as `off`, and the settings screen and the
daily security report say so.

**The one exception: the public demo.** `PRM_AI_MODE=demo-claude` runs the
language layer on Claude through the Anthropic API — and is honoured **only**
with `PRM_DEMO=1`, an installation of synthetic patients that resets every
night. On any other installation the value is read as `off`, the server log
says why, and the settings screen and the security report flag it (with an
`ANTHROPIC_API_KEY` left in `.env`). Even there every request passes the same
pseudonymisation layer, the per-visitor budget, the daily run limit and a daily
dollar cap (`PRM_DEMO_AI_DAILY_USD`). The adapter is
`src/lib/ai/claude-demo.server.ts`; the rule is `resolveMode` in
`src/lib/ai/boundary.ts`, with tests.

The mode is enforced in `src/lib/ai/settings.server.ts`, the one place every
model call already goes through. The daily security report states the mode,
the endpoint's host class, and flags any leftover provider key in `.env`.

## 3. The model never sees who the patient is

Even in `local` mode the model does not need identities to write a recall
message, and it does not need them. A pseudonymisation layer
(`src/lib/ai/redact.ts`) sits between the database and every prompt builder:

- Names, e-mail addresses, phone numbers and the national ID are replaced by
  placeholders (`{{firstName}}`) or by a per-run pseudonym (`patient #A1F3`)
  before the prompt is built. The model drafts with placeholders; the engine
  personalises at send time — which it already does for every template.
- Free text the patient wrote (an inbox reply) is scanned for the same
  identifiers before it is quoted.
- Aggregates go through unchanged: "214 patients due for screening" carries
  no identity.
- Tests feed a contact with known identifiers through every prompt builder
  and assert none of them appears in the outgoing request.

Today this layer does not exist: `contact-agent`, `inbox-assist` and the
Copilot put the patient's name, e-mail and phone into the prompt. That is the
first thing to change, before any new capability.

## 3a. The knowledge base is the only source of facts (since 2.7.0)

A prompt asking a model to use only the knowledge base is a request; the
code makes it a rule (`grounding.ts`). Every checkable fact a model writes —
a price, an hour, a date, a phone number, a duration, a percentage, a link
or an address — must appear in what the model was given: the knowledge
base in full, the conversation, the patient's own data. An automation's
agent node sends nothing with an unbacked fact and is told why; an inbox
suggestion shows the unbacked facts above the reply box. When the base has
no answer, the model writes a line "BRAK W BAZIE: …" that never reaches
the patient and becomes an open question in Ustawienia → PRM_Agent → Baza
wiedzy; answering it closes it, and three or more open ones are a
recommendation. The evaluation harness has reply cases for both.

## 4. Nothing new goes out without a person

- Routine flows (reminders, confirmations, follow-ups) run on the engine's
  rules, as they do now.
- Everything the agent **proposes** — a campaign, a message text, a cadence
  change, a call list — is a **draft** with a status: proposed → approved /
  rejected → sent. Approval is one click and is logged with who and when.
- **A new automation starts on trial** (since 2.4.0): its first N messages
  (5 by default, set per automation in the editor, 0 = no trial) are held
  in the same drafts queue, each with the exact text the patient would get.
  Approved, the message goes out through the ordinary send code, consent
  gate included; rejected, the step is skipped and the run goes on. After
  N approvals the automation sends on its own. Automations created before
  2.4.0 have no trial and send as they did.
- The consent check stays in the sending code, not in any prompt. A model
  talked into ignoring an instruction still cannot message someone who opted
  out. This exists today and does not change.
- Budgets (since 2.9.0): counted in **model runs a day**, not in money — a
  model in the clinic's network costs nothing per token, and its time is
  what one flow could take from the others. A limit for the installation
  (Ustawienia → PRM_Agent, default 2000) and one per automation (in the
  editor, default 100, 0 = the agent never asks the model). Past either,
  model steps are skipped until midnight; agent nodes take the first path
  and the run goes on; the log says so once a day, and the supervisor warns
  at 80%.

## 5. What the agent does — mapped to the website

| Website                                                               | Capability                                                                                                                                                                                                                                                                                                                 | How                                                                                                                                                                                                                                       | Model needed                                       |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| **Analyzes** "every reply, visit and no-show, segment by segment"     | **Signals**: reply rate to reminders, no-show rate and its trend by location, doctor, service and weekday, recall due, post-op without a reply after 48 h, first visit without a follow-up, patients drifting (no activity N months)                                                                                       | nightly job on the engine clock; SQL over contacts, visits, sends, events, inbox; stored in `agent_signals` with the period and the comparison                                                                                            | no                                                 |
| **Draws conclusions** "who is waiting, drifting or at risk, and why"  | **Predictions**: no-show risk per upcoming visit; best send time per patient; recall likelihood; reactivation score; expected replies for a campaign                                                                                                                                                                       | small models trained on the installation's own history (logistic regression / rate tables with priors), retrained nightly, stored in `agent_models`, scores in `agent_scores`; each score carries its top factors so the UI can say _why_ | no                                                 |
| **Prepares** "the message for each patient and a brief for your team" | **Recommendations** with evidence and a proposed action ("no-shows up 8% at Downtown → second reminder 2 h before"); **campaign drafts** (segment, channel, message, schedule); **call lists** for the front desk; **the weekly brief**; **the patient in three sentences** for the front desk before a call (since 2.8.0) | recommendations are rules over signals (reuse the supervisor's `agent_insights`); message text and the brief's prose come from the language layer, or from templates in `off` mode                                                        | drafts and prose: yes (local); everything else: no |
| **You decide** "approve in one click"                                 | **Drafts queue**: a screen listing proposals with evidence, the audience count, the exact text and the schedule; approve, edit, reject                                                                                                                                                                                     | `agent_drafts`; approval hands the campaign to the existing campaign runner with its throttle and consent gate                                                                                                                            | no                                                 |
| **Automates**                                                         | execution and monitoring of what was approved; the next brief reports the outcome                                                                                                                                                                                                                                          | PRM Engine as today                                                                                                                                                                                                                       | no                                                 |
| **Reports for every role**                                            | CEO: weekly brief (PRM_Agent → Brief); CFO: volumes and cost per channel, revenue and the no-show loss (Reports → Finance, since 2.6.0); Marketing: campaign performance and A/B (Reports → Marketing, since 2.6.0); IT: the daily security report                                                                         | role views over the same signals                                                                                                                                                                                                          | no                                                 |

Two consequences for the product story:

- **The agent is in the Community Edition**, entire. There is no reason to
  hold back a layer that runs on the clinic's own server anyway.
- **"Agent you control — model hosting"** on the website resolves to: _a
  model inside your perimeter, or none; never an external provider (the
  public demo on synthetic data is the only exception), never with identities; and what the agent may start doing is your decision._

## 6. Modules

```
src/lib/ai/
  provider.server.ts     one interface, adapters: anthropic, openai, gemini (exist) + local (new)
  local.server.ts        OpenAI-compatible adapter with the egress guard
  redact.ts              pseudonymisation; used by every prompt builder
  settings.server.ts     PRM_AI_MODE, budgets (extend)

src/lib/agent/
  signals.server.ts      nightly metrics → agent_signals
  predict/no-show.ts     train + score; factors
  predict/send-time.ts   reply-time histograms per patient and channel
  predict/recall.ts      due dates and likelihood
  recommend.server.ts    rules over signals → agent_insights (reuse)
  drafts.server.ts       proposals with status; approval → campaign runner
  brief.ts / brief.server.ts  the brief: template first, stored nightly, model polish optional
  language.ts            the checks a model's text must pass (numbers kept, draft rules)
  language.server.ts     brief polish and draft text through the provider, budget and log
  triage.ts              urgency / topic / owner by rules; the model's answer parsed and checked
  triage.server.ts       triage of inbound threads on the engine clock, model optional
  eval/cases.ts          the fixed cases of the evaluation harness, with their checks
  eval/run.server.ts     a run against the model in reach, stored whole
```

Existing modules move onto the same foundation without changing what they
do: the agent node in automations (`contact-agent`), inbox reply suggestions
(`inbox-assist`), the Copilot, the supervisor, the creative coder and the
builders all call the provider through the mode switch and the redaction
layer.

## 7. Local models

The local adapter speaks the OpenAI chat-completions protocol, so any of
Ollama, vLLM, LM Studio or llama.cpp works unchanged. The product does not
ship a model; it documents what works.

**Measured (2.11.0):** three open-weights models on Ollama, on an Apple M2
with 16 GB of unified memory and no discrete GPU, one model in memory at a
time. The evaluation harness (section 8), all 18 cases, the same code and
prompts for each:

| Model (Ollama tag, 4-bit)                                      | Size   | Polish | English | Time PL / EN  |
| -------------------------------------------------------------- | ------ | ------ | ------- | ------------- |
| Bielik 11B v2.3 (`SpeakLeash/bielik-11b-v2.3-instruct:Q4_K_M`) | 6.7 GB | 17/18  | 17/18   | 7.7 / 3.9 min |
| Qwen 2.5 14B (`qwen2.5:14b-instruct-q4_K_M`)                   | 9.0 GB | 18/18  | 18/18   | 5.0 / 4.0 min |
| Gemma 3 12B (`gemma3:12b`)                                     | 8.1 GB | 18/18  | 18/18   | 7.4 / 3.9 min |

All three are usable. Bielik's misses were one case per language, and
the checks in code caught both: a Polish draft with an invented number
(refused, nothing sent) and an English brief opening with two percentages
not in the data (dropped; the brief keeps the code's numbers). A miss at
this size moves between cases from run to run — in 2.10.0 it was a reply
with two invented web addresses — which is why the checks live in code.
Bielik is the smallest and was trained for Polish; Qwen and Gemma had no
miss in this round, Qwen was the fastest in Polish.

**Where to start: Bielik 11B.** One model is enough for every capability
of the agent. Bielik is the smallest of the three (6.7 GB), so a 16 GB
server keeps the most room for the database and the application — and
memory was the only serious failure in these runs. It was trained for
Polish, and the harness checks the rules, not how natural the Polish
reads. Its misses differ from run to run and the code caught every one.
Qwen 2.5 14B scored 18/18 and is the alternative where there is memory to
spare; switching is one `ollama pull` and one line in `.env`.

**Without a GPU.** The same Bielik, forced onto the processor alone
(`PARAMETER num_gpu 0` in an Ollama Modelfile), on the same M2:

| Bielik 11B, CPU only | Polish | English | Time PL / EN   | Speed                                     |
| -------------------- | ------ | ------- | -------------- | ----------------------------------------- |
| Apple M2, 8 cores    | 18/18  | 17/18   | 13.4 / 5.7 min | ~19 tokens/s reading, ~7 tokens/s writing |

Quality does not depend on where the model runs; time does — about twice
as long here, a draft in under a minute. The English miss was again a
brief opening with a number not in the data, dropped by the code. The M2
has unusually fast memory for a CPU; a typical clinic server with two
channels of DDR4 writes at perhaps half that speed, which still suits
drafts, the brief and triage, since none of them is waited on live. The
local adapter allows a request five minutes for this reason.

**One model in memory at a time.** Ollama keeps a model loaded for five
minutes after its last request. Two models of this size together fill
16 GB: the first Gemma run, started while Qwen was still loaded, took
3.4 hours instead of 7 minutes and lost five cases to timeouts and
truncated answers. On a 16 GB server set `OLLAMA_MAX_LOADED_MODELS=1`,
and since 2.11.0 an empty or cut-off answer is "model unavailable" — the
agent falls back on its rules — rather than an error.

Tuning history (Bielik, 2.10.0): the first English run scored 8/18 before
any tuning, the first Polish run 11/18 after one round of fixes.

What the first runs taught, and where it now lives in code rather than in
a prompt: a small model greets the patient by the pseudonym it was shown
(identifiers are refused), writes doses when a template asks for them
(medical advice is refused), invents a phone number and an e-mail address
(grounding catches them), routes results to the front desk (the owner
follows the topic), and puts the "not in the knowledge base" marker in the
middle of a line (the parser accepts it). A brief is opened by the model in
2–4 sentences; the numbers stay the code's.

Setup used — the server listens on loopback only:

```bash
OLLAMA_HOST=127.0.0.1:11434 OLLAMA_MAX_LOADED_MODELS=1 OLLAMA_NUM_PARALLEL=1 ollama serve
ollama pull SpeakLeash/bielik-11b-v2.3-instruct:Q4_K_M
PRM_AI_MODE=local PRM_AI_LOCAL_URL=http://127.0.0.1:11434/v1 PRM_AI_LOCAL_MODEL=SpeakLeash/bielik-11b-v2.3-instruct:Q4_K_M PRM_LOCALE=pl bun run agent:eval
```

- Swap the model by changing `PRM_AI_LOCAL_MODEL` and run the harness
  again; it decides, not a brand name.
- Hardware: an 11–14B model at 4 bits answers a case in about 13–26 seconds
  on 16 GB of unified memory with its GPU, and in about 20–45 seconds on
  the processor alone.
  Signals and predictions need none of this.
- Enterprise can supply and size the model host inside the clinic's
  perimeter; Community brings its own endpoint.

### 7.1 Every feature on a model without tools (since 2.28.0)

The Copilot, the automation and segment builders, the AI Agent node, the
supervisor and the security report all ask the model to call a tool.
Bielik's chat template has none, and Ollama refuses such a request ("does
not support tools"). The local adapter then carries the tools in the prompt
(`src/lib/ai/prompt-tools.ts`): each tool's name, description and
parameters go into the system text, and every reply is one JSON object —
a call, `{"tool": "<name>", "input": {…}}`, or the answer,
`{"tool": "answer", "text": "…"}`. The reply is held to a JSON schema with
one branch per tool (`response_format`, which Ollama, vLLM and llama.cpp
honour), so the model cannot wrap a call in prose or invent a tool's result
instead of asking for it. A feature that works only with a call (the
builders, the supervisor, the agent node) gets no answer branch. The call
comes back as an ordinary tool call; the features cannot tell the
difference.

`PRM_AI_LOCAL_TOOLS` decides: `auto` (the default) tries native tools and
switches to the prompt for a model the server refuses, remembering it until
restart; `native` never switches; `prompt` always uses the prompt. A server
that refuses the schema gets the same prompt without it, and the call is
read from free text, with one reminder when a reply announces a call and
stops.

Images: a text-only model is sent the request without them, and the
Creative Studio says that the email was written from the description
alone. Coding from a design needs a model that takes images.

What a smaller model needs that a large one inferred: today's date and
which visits are ahead (the patient card and the agent node now get both,
plus the three-sentence summary counted by the code). Measured on Bielik
11B, M2, 16 GB: a Copilot question with one tool in 10–20 s, an automation
from a description in about a minute, the patient summary in under a
minute. The facts are right; the reading of them is an 11B model's — it
can still miscount a tool's result, which is why the answer names the tool
it used.

The patient summary does not make reception wait (since 2.29.0). The last
one is kept per patient (`contact_summaries`) with a fingerprint of the
facts, the model and the prompt version, and the card shows it at once with
the time it was made; when the facts no longer match, the card says so and
"Podsumuj ponownie" writes a new one. A background pass on the engine clock
writes summaries ahead for patients with a visit today or tomorrow whose
fingerprint changed: one per pass, two minutes apart, not while someone is
waiting for the model on a card, and only up to 80% of the daily limit. It
is started from the tick, not awaited, so automations do not wait a minute
behind it. The facts are a short extract — the latest 5 visits, notes and
6 messages with totals beside them, page visits counted by address — with
today's date at the end, so a question right after a summary reuses the
prompt the server has already read. Measured on Bielik 11B Q4, M2 16 GB,
synthetic long record: 7,298 → 3,447 prompt tokens, 508–878 → 346–400
answer tokens, 138–205 s → 64–108 s per summary (the spread is the
laptop's memory pressure), and a follow-up question 122 s → 24 s. A summary
is a copy of the record: it is deleted with the patient (the card's delete
and the `delete_contact` action) and by the supervisor sweep after 30 days
or once its patient is gone. The answer is not streamed: the provider
layer returns a whole completion, and streaming would need a second path
through the local adapter, the redaction wrapper and the server function.

## 8. How we know it holds

- **Egress test**: in `local` mode, every prompt builder is run against a
  fake `fetch`; any request to a public host fails the test suite.
- **Redaction test**: a contact with known identifiers goes through every
  prompt builder; the outgoing text is asserted to contain none of them.
- **Evaluation harness** (`src/lib/agent/eval/`, since 2.1.0): a fixed set
  of cases — the product's own prompts for drafts, the brief and triage, with
  traps for medical advice, an invented link or phone number and a changed
  number — put to the model in reach and judged by code. Run from PRM_Agent
  → Kierunki before enabling a direction, or `bun run agent:eval` before a
  prompt or a model changes (exit code 1 on any failure, for CI). The last
  score is the evidence on every model direction and a line in the brief.
- **Decision log** (since 2.5.0): every recommendation, draft, direction,
  triage and trial decision is a row in the engine log with its evidence.
  PRM_Agent → Dziennik reads them with who acted — a person (by name), the
  agent's own rules, or a model — and where to look next. Every list row
  says why the patient is on it; the patient's card says what the agent
  holds about them and why (`explain.ts`, `explain.server.ts`).
- **Security report**: states the mode and the endpoint host class
  (loopback / private / allowlisted), and flags a leftover provider key or
  `hosted` setting in `.env`.

## 9. Phases

1. **Foundation (no model required).** `PRM_AI_MODE`, the local adapter
   with the egress guard, the redaction layer applied to the existing prompt
   builders, the egress and redaction tests. Signals job; no-show prediction
   with factors; recall and call lists; the weekly brief from a template;
   the drafts queue screen. After this phase the website's "Analyzes →
   Draws conclusions → Prepares → You decide" is true with the AI off.
2. **Language on top.** Local model drafts for campaigns (done in 1.70.0)
   and replies; the brief polished by the model (done in 1.70.0);
   recommendation explanations; triage of inbound messages (urgency,
   topic, owner — done in 1.71.0).
3. **Roles and measurement.** CFO and Marketing views, A/B split with
   results in the brief, goals and conversion per campaign, the evaluation
   harness in CI.

## 10. The website — claims to correct before launch

The landing page describes a product that mostly exists; a few lines
described one that does not. The decisions below were applied to the page
canvas on 2026-10-14; the table stays as the record of what was claimed
and why it changed. The "Open REST API" and "Audit trail" rows were
updated for 2.17.0–2.25.0 and are not on the page yet:

| On the page                                                                                                          | In the product                                                                                                                                                                                                   | Do                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| "Built on NestJS, Node.js, TypeScript"                                                                               | TanStack Start, React, Bun, SQLite (libSQL), Docker                                                                                                                                                              | replace the stack line                                                                                                |
| "Open REST API"                                                                                                      | a booking webhook, a lead webhook, outgoing webhooks to approved destinations (since 2.17.0) and a read-only MCP endpoint; no general REST API                                                                   | say "webhooks in and out and a read-only assistant API" or put a REST API on the roadmap and label it                 |
| "SSO [to confirm]"                                                                                                   | password + 2FA (SMS or authenticator); no SSO                                                                                                                                                                    | marked as Enterprise roadmap                                                                                          |
| "Audit trail", "Hardened API"                                                                                        | daily security report, signed webhooks and rate limits; since 2.21.0–2.25.0 sign-in required by construction (checked in CI), an enforced CSP, key rotation, an administrative actions log and dependency review | keep both, say what each means; the audit trail is in since 2.24.0                                                    |
| "no-shows up 8% at Downtown", "Post-op, no reply after 48 h", "Screening due in 30 days", "Replied to reminders 71%" | per doctor / specialisation / site (site since 2.2.0, from the booking webhook's `placowka`); "after a visit, no reply" (7 days); recall = a year since the last visit; e-mail opens and clicks                  | copy changed to what the agent measures; "at Downtown" restored in 2.2.0                                              |
| "Agent you control — model hosting [to confirm]"                                                                     | sections 2 and 11                                                                                                                                                                                                | "No external AI provider in the product. The model, if any, runs in your network; what the agent may do, you enable." |
| "[Agent availability in Community: to confirm]"                                                                      | section 5                                                                                                                                                                                                        | the agent is in Community                                                                                             |
| "Runs on HIPAA-eligible infrastructure under your own BAA"                                                           | true for self-hosting; the Polish page uses RODO                                                                                                                                                                 | keep; legal review as the SEO spec already says                                                                       |
| "No copy of patient data at PRM Core"                                                                                | true by architecture: no telemetry, update check downloads only                                                                                                                                                  | keep, and link the README's "Update notices" section as the evidence                                                  |
| "Encryption at rest, SBOM, pen-test report"                                                                          | not provided today                                                                                                                                                                                               | decide what Enterprise delivers; remove the rest                                                                      |
| "Patient Communication Standards" PDF, 5 rules                                                                       | rules 01, 04 and 05 are enforced in code (consent gate, drafts queue, redaction); 02 and 03 are guidance, plus a sending window and pace for campaigns and, since 2.12.0, for automations                        | write the PDF from what the code enforces, in that order                                                              |

## 11. The agent develops itself; the administrator sets the direction

The agent improves inside the installation, on the installation's data, and
asks a person only about _what it may start doing_:

- **It trains itself.** The no-show model is retrained every night on the
  clinic's own visits. Its skill against the base rate is measured on visits
  it did not learn from — a copy trained on the older 75% of the decided
  visits, scored on the most recent 25% — and is a signal with yesterday's
  value beside it (`model.no_show_heldout_skill`, since 2.28.1; before that
  it was measured on the training visits and overstated). The brief and the
  dashboard report it with the number of visits it was measured on, or "too
  little data to assess" when the recent visits hold fewer than five of
  either outcome. Signals, thresholds and lists follow the data with no training at all.
- **It learns from decisions.** Three kinds, all kept in `agent_examples`
  and used only with the "learn from the team's decisions" direction
  enabled (since 2.3.0):
  - the final text of every approved draft — the model sees the latest
    ones when it writes the next draft: the house style, not a constraint;
  - a triage the front desk corrected in the inbox — the message,
    pseudonymised before it is stored, with the team's verdict
    (urgency/topic/owner); the model sees the latest ones when it triages:
    "this is how we sort". The verdict stands on the thread until the
    patient writes again;
  - a dismissed recommendation — the numbers it was dismissed at become the
    bar: the same finding returns only when a count is half as large again
    or a rate has risen by another 5 pp, and then as new. Without the
    direction a dismissal stays final, as before.
    Examples never leave the database.
- **It proposes directions.** When the state gives grounds — a model in
  reach, a first approval, a data gap such as a fifth of contacts without a
  phone — the agent proposes a direction (`agent_directions`, `directions.ts`):
  what would change and why now, with the evidence. The administrator
  enables or declines it on PRM_Agent → Kierunki; the proposal is refreshed
  nightly while it waits and never enabled by the agent itself. Every model
  capability (drafts, the brief, triage) is such a direction, so a model that
  appears on the network changes nothing until someone says so.
- **It reports on itself.** The brief's last section says how the model is
  doing, how many examples it has, and what waits for a decision.
- **It can be tuned on its own decisions** (since 2.26.0, opt-in): the
  base model's weights never change by themselves; an installation may
  train a LoRA adapter on its examples outside the application, and the
  administrator switches to it only through the evaluation gate — section 12.

## 12. A tuned model: a LoRA adapter per installation (since 2.26.0)

"Learning from the team's decisions" (section 11) puts the latest approved
texts into the prompt; the model's weights stay as they were downloaded.
An installation that has gathered enough decisions can go one step further
and train a **LoRA adapter** — a small set of extra weights on top of the
base model — on those same examples. The product does the parts that touch
patient-related data and the decision; the training itself runs outside the
application, on a machine inside the clinic's network, by hand.

**The adapter belongs to one installation.** It is derived from
pseudonymised, patient-related text of that clinic, so it is treated like
the database: trained inside the installation's network, stored next to
the database, never uploaded (no `--upload-repo`, no model hub), never
copied to another clinic, never shipped with the product. A clinic that
wants a tuned model trains its own. The screen says so, and so does
`manifest.json` next to every exported set.

### 12.1 Export — `bun run agent:export-training`

```bash
bun run agent:export-training -- --dry-run                      # counts only
bun run agent:export-training -- --out /data/adapter-training   # writes the set
```

- Reads `agent_examples` of kinds `draft` (the final text of an approved
  draft, paired with its draft: title, audience, the rule's template) and
  `triage` (a message the front desk re-triaged, pseudonymised when it was
  stored, with the team's verdict). Dismissals are numbers and are left out.
- Each example becomes one chat line in the shape the product really sends:
  the production system prompt, the production user prompt, and the team's
  answer as the assistant turn (a triage answer is the JSON the parser reads,
  with a reason built from the verdict). Few-shot examples are not repeated
  inside the prompt — the adapter is meant to carry the style instead.
- **Every line is checked again for identifiers** and refused, not cleaned,
  when anything a person wrote still contains one: an e-mail address, a
  phone number or a PESEL by shape; a contact pseudonym (`#a1b2c3`) or a
  patient number (`PRM-…`); a surname of any contact of the installation,
  in a declined form too ("Kowalskiej" for "Kowalska"). Surnames count when
  capitalised and not a word of the product's own prompt, so a patient
  called Zima does not refuse every line that says "zimą". First names alone
  are not treated as identifiers. Lines an approved text would fail today's
  draft rules with (a dose, a link, a number) are refused too.
- Below **200 lines** (`--min` to change it) nothing is written and the
  script exits with 1: an adapter from fewer examples learns chance, not a
  house style. The count of refused lines by reason is printed and stored.
- Writes `train.jsonl`, `valid.jsonl` (about 10%, the same examples on the
  same side every time) and `manifest.json` (counts only, no text), each
  with permissions `0600`. It refuses to write inside the application
  directory: a file in the checkout is one `git add` away from a public
  repository. Delete the set when the adapter is trained.

### 12.2 Training — outside the application

Nothing below is installed or run by the product. Numbers marked
_estimate_ are not measured on this product yet; the first real run should
replace them here, as section 7 did for inference.

**Downloads** (once, on the training machine):

| What                                                                | Size                                     |
| ------------------------------------------------------------------- | ---------------------------------------- |
| Bielik 11B v2.3 Instruct, Hugging Face weights (bf16 safetensors)   | ~22 GB                                   |
| the same converted to MLX 4-bit (`mlx_lm.convert -q`, made locally) | ~6 GB on disk, no download               |
| `mlx-lm[train]` (Python, Apple Silicon)                             | a few hundred MB with MLX                |
| llama.cpp (source; `llama-quantize`, `convert_hf_to_gguf.py`)       | ~100 MB of source, built locally         |
| GPU route instead: PyTorch with CUDA, `transformers`, `peft`        | ~3–5 GB of wheels, plus the same weights |

**Apple Silicon — MLX (QLoRA).** `mlx_lm.lora` trains with QLoRA when the
model it is given is quantized, reads the chat format of the export
directly, and with `--mask-prompt` counts the loss on the answer only:

```bash
python -m venv ~/mlx && . ~/mlx/bin/activate && pip install "mlx-lm[train]"
mlx_lm.convert --hf-path speakleash/Bielik-11B-v2.3-Instruct -q --mlx-path ~/models/bielik-11b-4bit
mlx_lm.lora --model ~/models/bielik-11b-4bit --train --data /data/adapter-training \
  --mask-prompt --batch-size 1 --grad-accumulation-steps 4 --num-layers 16 \
  --grad-checkpoint --iters 500 --adapter-path /data/adapter-bielik
```

- `--iters` ≈ lines × epochs ÷ batch size: 1,000 lines for two epochs at
  batch 1 is 2,000. Watch the validation loss it prints; stop when it rises.
- Memory (_estimate_): ~6 GB of 4-bit weights plus activations — about
  9–12 GB peak at batch 1 with gradient checkpointing. A 16 GB Mac is the
  floor (stop Ollama while training, `--num-layers 8` if it swaps); 32 GB
  is comfortable.
- Time (_estimate_): a line of the export is ~400–500 tokens, most of it
  the system prompt. MLX's own guide gives ~250 tokens/s for a 7B model on
  an M1 Max; an 11B model on a base M2 is several times slower. Expect
  roughly 20–45 minutes for 200 lines and 2–4 hours for 1,000 lines over two
  epochs on a 16 GB M2; under an hour on an M-series Max.

**NVIDIA GPU — PEFT (QLoRA).** The same JSONL works with `transformers`,
`peft` and `trl` (`SFTTrainer` reads `messages`), or with Unsloth: 4-bit
base, LoRA rank 16 on the attention and MLP projections, the model's own
chat template. _Estimate:_ 12–16 GB of VRAM at 4 bits (a 24 GB card such as
an RTX 3090/4090 or an L4 is enough), 15–30 minutes for 1,000 lines over
two epochs; LoRA on bf16 weights needs ~30 GB or more. The result is a PEFT
adapter directory (`adapter_config.json`, `adapter_model.safetensors`).

### 12.3 Registering the tuned model on the model server

The product only needs a **second model name on the same server**,
`PRM_AI_LOCAL_ADAPTER_MODEL`; how the server builds it is up to the server.

- **Ollama.** Older Ollama releases accepted `ADAPTER` in a Modelfile on
  top of the base (`FROM SpeakLeash/bielik-11b-v2.3-instruct:Q4_K_M` +
  `ADAPTER ./adapter.gguf`), and the Modelfile parser still knows the word —
  but the current server refuses it ("LoRA adapters are no longer
  supported", checked against Ollama's source on 2026-10-16). Check your
  version with a test `ollama create` before relying on it. The route that
  works with any version is to **fuse** the adapter into the base and
  import the result as a model of its own:

  ```bash
  mlx_lm.fuse --model ~/models/bielik-11b-4bit --adapter-path /data/adapter-bielik \
    --de-quantize --export-gguf --gguf-path /data/bielik-prm-f16.gguf   # fp16, Mistral-type: supported
  llama-quantize /data/bielik-prm-f16.gguf /data/bielik-prm-Q4_K_M.gguf Q4_K_M
  ollama show --modelfile SpeakLeash/bielik-11b-v2.3-instruct:Q4_K_M > Modelfile
  # replace the FROM line with: FROM /data/bielik-prm-Q4_K_M.gguf  (keep TEMPLATE and PARAMETER)
  ollama create bielik-prm -f Modelfile
  ```

  GGUF export from `mlx_lm.fuse` is for Mistral-, Mixtral- and Llama-type
  models in fp16 — Bielik is Mistral-type; a model trained at 4 bits is
  de-quantized on the way (`mlx_lm.fuse --help` lists the flags of the
  installed version). The fused model is a full copy (~6.7 GB at Q4_K_M) and carries the
  adapter's knowledge: keep it under the same rules as the adapter. For a
  PEFT adapter, merge it with `peft` (`merge_and_unload`), then
  `convert_hf_to_gguf.py` and `llama-quantize` as above. With the default
  `OLLAMA_MAX_LOADED_MODELS=1` the base and the tuned model take turns in
  memory; the comparison loads each once.

- **vLLM** (GPU) serves a PEFT adapter under its own name without fusing:
  `--enable-lora --lora-modules bielik-prm=/data/adapter-bielik`.
- **llama.cpp server** loads a GGUF LoRA (`convert_lora_to_gguf.py
/data/adapter-bielik --base <base model config dir>`) with `--lora`.

Then in `.env`: `PRM_AI_LOCAL_ADAPTER_MODEL=bielik-prm`, next to
`PRM_AI_LOCAL_MODEL`, which stays the base model.

### 12.4 The gate and the switch

- The "Dostrojony model" direction is proposed when the second name is set
  and the model server is inside the perimeter; its card on PRM_Agent →
  Kierunki shows the last score of each model side by side.
- **Porównaj modele** (or `bun run agent:eval -- --compare`) runs the full
  harness against the base model and then the tuned one; both runs are
  stored in `agent_evaluations` under their own model names.
- **Włącz** is refused unless both models were run on the same set of cases
  and the tuned one passed **no fewer** cases. The two scores are recorded
  with the decision (`agent_directions.evidence`: `base`, `tuned` and both
  model names) and in the engine log.
- Enabled, every language feature — drafts, the brief, triage, replies,
  the copilot — uses the tuned model; the gates of each direction, the
  pseudonymisation and the checks in code are unchanged.
- **Wróć do modelu bazowego** is one click and needs no evaluation. The
  agent also goes back by itself when a newer run shows the tuned model
  worse (a retrained adapter, new cases in an update) — returning is always
  allowed, enabling waits for a person. Removing the variable from `.env`
  falls back to the base model as well.
- After retraining under the same name, run the comparison again before
  trusting the old score: the gate compares the last runs it has.

## 13. A call-list policy (since 2.32.0)

Out of the box the "Visits at risk of a no-show" list holds every upcoming
visit whose risk is at least 30%. An installation can replace that rule with
a **call-list policy**: a module that decides, for each scored upcoming
visit, whether the front desk should call, what the call is worth, and why.

The product ships no policy. It provides the place for one
(`src/lib/agent/call-policy.ts`, `call-policy.server.ts`):

- **A policy sees a visit, not a person**: the visit's id, start, price, the
  no-show probability and its factors, and whether the contact has a phone
  number at all. No name, phone number or e-mail.
- **Its answer is stored once** in `agent_assignments`: an arm ("call",
  "hold", …), whether the visit is on the call list, the call's expected
  value in grosze and one sentence for the front desk. The arm is never
  changed afterwards, so a policy that draws its arm at random compares like
  with like.
- **The outcome is written back** each night — attended, no-show, cancelled
  or gone from the booking system — and the whole resolved history is handed
  to the policy on its next run, so it can learn from what followed its
  decisions.
- **The list and a report** — with a policy in force the list is the
  policy's, most valuable call first, with a "Call value" column; the
  policy's own report (title, a summary, a few figures) is shown above it.

A policy is a file `src/lib/agent/policies/<name>.policy.ts` exporting
`policy: CallListPolicy` (found at build time), or one registered from code
with `registerCallListPolicy`. `enabled()` is read on every run: a policy
that answers `false` leaves the 30% rule in force. A policy that throws is
logged in the engine log and stores nothing.

## 14. The patient queue: freed slots (since 2.33.0)

When a patient cancels, the slot is lost unless somebody else takes it. The
**Freed slots** tab of PRM_Agent lists every cancelled visit of the next 14
days whose time is still free — the doctor has no other visit at that time —
and, for each, up to five patients worth offering it to, best first:

1. **the waiting list** — patients tagged `lista-rezerwowa` or `waitlist`
   whose later visit is with this doctor or in this specialty, or who have
   nothing booked at all and were seen in this specialty before;
2. **a later visit with the same doctor** — they could simply come sooner;
3. **a later visit in the same specialty**, with another doctor;
4. **no next visit** — the last visit in this specialty was eleven months
   ago or more, or it was the only one, and nothing is booked there.

Within a group, the patient who gains more days comes first, then the one
who usually comes to the slot's location. Nobody is offered a slot who has
no phone number, has another visit within three hours of it, or cancelled
that very visit. Every candidate comes with one sentence saying why.

It is a suggestion for the front desk. The agent reads the booking system
and does not write to it: nobody is messaged from this tab, and the visit is
moved in the booking system by a person. The list is computed on every read
(`src/lib/agent/queue.ts`), so a cancellation shows up as soon as it is
stored — by the booking webhook or the booking-system sync — and a slot
disappears when its time passes or the doctor's calendar fills it again.

To put a patient on the waiting list, add the tag `lista-rezerwowa` (or
`waitlist`) on the contact card, or from an automation.

## 15. A doctor's conversation goes to a named specialist (since 2.34.0)

The triage decides who a patient's message is for: the front desk, a doctor,
billing or the manager. "A doctor" is a role; a clinic has many. When the
triage — the rules, the model or a person correcting it — sends a
conversation to a doctor, the agent now names which one
(`src/lib/agent/specialist.ts`), from what the installation already knows
about the patient and never from the medicine in the message:

1. a doctor the patient **names** in the message, among the doctors of their
   own visits (by surname, in any grammatical case);
2. the doctor of the **most recent visit**, when it was in the last 90 days;
3. the doctor of the **next visit**;
4. the doctor of the **last visit**, however long ago.

A patient with no visit that has a doctor gets nobody named; the
conversation stays with the role for a coordinator to pass on.

In the inbox the conversation shows the specialist's name with one sentence
saying why, and the list can be narrowed to one specialist. When a staff
account has the same first and last name as the doctor (titles aside) and
nobody has picked the conversation up, it is assigned to that account; a
conversation somebody already holds is never taken from them. The reply
draft stays a click away ("Suggest a reply"), written from the knowledge
base and the patient's record, and nothing is sent without a person.

## 16. Answering patients' messages on its own — an automation, not a default

The inbox never sends anything by itself: "Suggest a reply" drafts, a person
sends. An installation that wants routine messages answered without a
person builds that as an **automation**, where the autonomy is granted
explicitly and can be withdrawn by switching the automation off:

- trigger **A patient's message** (`chat_message`; any channel, or one);
- an **AI Agent** node with "may write messages" switched on, a goal that
  says what to answer and what to hand on, and one path per outcome — put
  the path that leads to a person **first**: without a model, over a limit
  or after an error the node takes its first path;
- whatever should follow each path — a tag for the front desk's list, an
  end of the process.

Every message the node writes is checked in code before it leaves (section
3a): a price, time, date, phone number or link that is not in the knowledge
base or the patient's record stops it, as does text that reads as medical
advice or contains an internal identifier, and the consent gate applies as
to any send. A stopped message is logged with the reason, the model is told
why, and nothing goes out. The automation's own daily limit of model runs
(`aiCallsPerDay`, 100 by default) keeps one busy inbox from spending the
installation's whole budget.

The public demo ships such an automation — "A patient's message — the AI
Agent answers or hands it on" — with paths to the front desk, "answered"
and the doctor, limited to 40 model runs a day.
Since 2.37.0 it ships paused: the demo runs with cases on (section 18),
which take every patient's SMS and e-mail.

## 17. The earlier-slot queue: a freed slot is offered by SMS (since 2.36.0)

Section 14 is a list for a person to phone from. This is the other half: when
a visit is cancelled, the engine itself offers the freed slot to patients who
**already have a later visit of the same kind and agreed to be told** — and
moves the visit of the first one who says yes. There is no separate waiting
list to sign up for: the consent sits on the visit.

It is **off until an administrator turns it on** (PRM_Agent → Freed slots →
Queue settings). The view, the report and the settings are in the same tab,
above the phone list of section 14.

### The consent — per visit, about handling the visit

Two answers are stored on each visit (`contact_visits`), with their source
(`online`, `phone`, `sms_followup`, `staff`) and time:

- `earlierSlotOptIn` — "tell me if an earlier slot opens";
- `sameDayCallOptIn` — "you may also call me on the day of the visit" (only
  meaningful with the first).

They come from three places: the **booking webhook** (fields in
`docs/WEBHOOK-BOOKING.md`), the **front desk** on the patient's card (the
card shows the two questions to read out), and — when the setting "ask for
the consent by SMS" is on — an **SMS question** to a patient whose booking
channel sent no answer at all. A channel that never asked is not a refusal;
a `false` is, and such a patient is not asked again.

The consent ends when the visit takes place, is cancelled or is moved to an
earlier slot, when the patient replies `STOP OFERTY` / `STOP OFFERS`, or
after ten offers in a row without any reaction (configurable). It is not a
marketing consent and is not gated by one: it concerns the patient's own
visit. Only a do-not-contact mark blocks it.

### Three windows, counted from the freed slot's start

| Window | When                             | What happens                                                                                                                                  |
| ------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **A**  | tomorrow or later                | SMS in waves of five; a wave expires after 120 min (two days ahead or more), 45 min (24–48 h), 30 min (tomorrow), then the next wave goes out |
| **B**  | today, three hours or more ahead | phone only, and only patients with the same-day consent; one at a time                                                                        |
| **C**  | less than three hours ahead      | nobody is disturbed; the slot is recorded as lost to a late cancellation                                                                      |

The three-hour threshold, the wave size and the expiry times are settings;
the threshold can differ per service. SMS go out between 08:00 and 20:00 and
calls in the front desk's hours — a slot freed at night waits for the morning.

A candidate has a **later** visit with the same doctor (or the same service,
or both — a setting), at the same site, not longer than the freed slot, a
phone number, no other visit colliding with the freed slot, and has not been
offered anything else that day. The order is one weighted score: how many
days the patient gains (half of it), how often they answered earlier offers,
whether the service is marked as a priority, and how long ago the consent
was given.

### First to confirm wins — and the chain

A reply of `TAK` / `YES` claims the slot with one conditional update, so two
answers arriving in the same second cannot both win. The winner gets a
confirmation; a patient who answers afterwards gets "the slot has already
been taken, your visit stays as it is" (or everybody gets it at once — a
setting). An unclear answer gets one clarifying question; a question from
the patient goes to the inbox like any other message, and the offer stays
open. A reply to an offer is handled by the queue and starts no
"patient wrote" automation.

The visit the winner leaves is itself a freed slot, and goes through the same
process — until a slot falls into window C or nobody is left.

### Writing to the schedule

`ScheduleProvider` (`src/lib/slots/schedule-provider.ts`) is the one seam to
the schedule: is the slot still free, move this visit.

- **No booking system connected** — the visits live in PRM Core, and the
  move is written at once (the new visit and the cancellation of the old one
  in one batch, idempotent by the offer's id). With "the front desk approves
  the move" on, it waits for a click instead.
- **A booking system connected** — PRM Core reads it and does not write to
  it. The slot is marked "accepted — to be moved", the patient is told the
  front desk will confirm, and the front desk moves the visit in the booking
  system and clicks **Visit moved** (or **Could not be moved**, which puts
  the slot back on offer and tells the patient their visit stands).

`src/lib/slots/fhir/` holds a mapping of the same operations to FHIR R4
resources (Appointment, Slot, Schedule, Consent, AuditEvent; a transaction
Bundle for the move) and a provider built on it. It is **not connected to
anything and claims no conformance** with any national profile: it exists so
that a future integration is a configuration, not a rewrite.

### Window B without a voice machine

The product ships **no voice bot**. `VoiceCaller` (`src/lib/slots/voice.ts`)
is the seam where one plugs in; a caller must disclose that it is a machine
and offer the front desk at any moment, and its script needs a lawyer's
review before it talks to a patient. Without one, every window-B candidate
becomes a **call task for the front desk** in the Freed slots view, with the
outcome buttons _Agreed / Declined / No answer_. With one, patients aged 65
or more, first-visit patients, priority services and anybody who hung up on
the machine before still go to the front desk.

### What the front desk sees and can do

Every freed slot with its window and time left, who was offered it and what
they answered, who is next in line; **stop the automation** for one slot,
mark it **taken by hand**, **send the offer now** to a chosen candidate
(never to somebody without the consent), and add a free slot that did not
come from a cancellation.

### The report

Freed slots, filled by the queue (overall and per window), lost — split into
_cancelled too late_, _no candidates_, _nobody accepted_ — the value
recovered and lost, the median time to fill and the median number of days a
visit was brought forward, offers accepted per channel, and the calls the
front desk made; by doctor and by service. Two published Fast Pass figures
are shown next to the clinic's own as a reference, not as a promise.

A late cancellation is recorded as a fact about the slot. It is available
as an input (`lateCancellations`) but does not change the no-show model.

## 18. Cases: every patient message has an owner (since 2.37.0)

Section 16 answers a message with an automation and a model. Cases are the
other way, built in and **deterministic**: every SMS or e-mail from a
patient becomes a **case** with a number (`#1001`, …), a category, a status
and somebody responsible — the agent, the front desk or a named doctor —
and the doctor is reached by SMS or e-mail **without the patient and the
doctor ever seeing each other's number or address**.

Cases are **off until an administrator turns them on** (Cases → Case
settings). While they are on, a patient's SMS or e-mail starts no "patient
wrote" automation — the case answers it, and two answers would be one too
many. The demo's automation of section 16 is therefore paused there.

### What happens to a message

`recordInboundMessage` (the inbox) hands every SMS and e-mail from a known
patient to `handlePatientMessage` (`src/lib/cases/engine.server.ts`). A
short follow-up ("thank you", "ok") or more about the same matter within
`followUpMinutes` joins the open case; a second topic starts a second case.
The classifier (`src/lib/cases/classify.ts`) works on word stems, in Polish
and English, in this order:

| Category                 | Example                                   | What the agent does                                                                                                                                              |
| ------------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **alarm**                | "chest pain, my arm is going numb"        | at once an SMS with the emergency number (112 in Poland, 911 in the US, or the clinic's own), the case to the desk at the top of the list; no doctor's handshake |
| **from recommendations** | "how long should I keep the dressing on?" | a quote of the doctor's recommendations from the patient's card, as a draft for the desk to approve — only when the card has recommendations                     |
| **medical**              | "is the swelling normal?"                 | to a doctor (below)                                                                                                                                              |
| **organisational**       | opening hours, address, parking, payments | a short answer itself — "Automated message: …" — if the topic is on the list in the settings and the knowledge base has an entry; otherwise a draft for the desk |

A visit confirmation is answered from the patient's next visit. A question
the knowledge base cannot answer is recorded as a gap (PRM_Agent → Knowledge).
The agent gives no medical advice of its own: a doctor's draft is built
from recommendations a person entered on the card (patient card → Messages
→ Cases and recommendations), never invented.

### The doctor: header, 1/2/3, question, OK

The doctor is chosen as in section 15 (named in the message, the recent
visit, the next one, the last one), with a confidence (0.95 / 0.85 / 0.75 /
0.55). Below `minRoutingConfidence`, or for a doctor without a contact in
the settings, the case goes to the desk instead.

1. **Header** — only the case number, its title, the patient's first name
   and surname initial, and (a setting) the visit's date:
   `Case #1003: Swelling after stitches. Anna K., visit 12/12. Reply: 1 = I'll answer, 2 = not my patient, 3 = to the front desk.`
   This disclosure is in the audit trail (`case.disclosed`).
2. **1** — the question follows, with the agent's draft if there is one.
   **2** — the refusal is kept; the case goes to the next candidate or to
   the desk. **3** — to the desk.
3. **OK** sends the draft; any other text is the doctor's own answer. The
   patient gets "Doctor's answer (Dr …): …".

Above `skipHandshakeAboveConfidence` (a setting, off by default) header and
question go in one message; "2" still works. A doctor with several open
cases is asked to start the reply with the case's number ("1004 OK").
After `doctorMinutes` the doctor gets one reminder; after another hour the
case goes to the desk and the patient hears "your case is in progress —
we will answer by …". The desk has `staffMinutes`; then the next person is
told and the patient gets the time of the answer.

**Medical answers not by SMS** (`medicalViaEncryptedEmail`, on by default):
the patient gets only "the doctor has answered, the front desk will send it
through a secure channel", and the desk gets a task. The product sends no
encrypted e-mail itself; turn this off only with test data, as the demo does.

### Privacy, checked in code before every send

- To a **patient**: no phone number or address of any doctor in the
  settings (the last nine digits are compared, so spaces and `+48` do not
  hide one). A stopped answer goes to the desk.
- To a **doctor**: no phone number or address of the patient. The patient's
  own words are quoted, so "call me at 512 345 678" stops the question.
- A doctor's answer that names a medicine not in the case (after "take",
  or before a dose; after "use/apply" only a capitalised brand) or another
  patient's first name is held: the doctor must confirm with YES.
- Every send, every disclosure, every block and every action of the desk
  (approve, correct, forward, take over, close, assign) is in the audit trail.

### Who wrote it — and the inbound webhooks

Each message in a case carries its author (`patient`, `agent`, `staff`,
`doctor`) and, for a corrected draft, the original and who corrected it.
The patient sees a label: "Automated message:", "Front desk:", "Doctor's
answer (…)". The inbound SMS and e-mail webhooks ask `routeInbound` first:
a doctor's reply (by number, or by the `sprawa+<token>@` reply-to address
of an e-mail), a number shared by several patients ("who is it about? 1 —
Joanna, 2 — Kacper") and a sender nobody knows (asked for name, surname and
date of birth, nothing medical, a task for the desk to assign) are handled
there. With cases off the webhooks behave as before.

### The screens

**Cases** in the menu, with the number of cases waiting for the desk: a
list refreshed every 10 seconds (filters: status, who, category, agent
only), a short sound when a new case waits, and the case itself — the
thread with authors, the draft to approve or correct, forward to a doctor,
take over (the agent stops writing in this case), close, assign an unknown
sender. The administrator's settings and the doctors' contacts are on the
same screen. On the patient's card, Messages shows the patient's cases and
the recommendations editor.

Not built: delivery reports (`providerMessageId` stays empty), working
hours for the doctors' deadlines (absolute minutes), a dedicated relay
number per case (the sender number is one setting; `relay_bindings` already
pairs a doctor, a number and a case).

## 19. Visit confirmation, doctors' substitutes and the dashboard (since 2.38.0)

**Visit confirmation** (`src/lib/visits/confirm.ts`, `confirm.server.ts`;
off by default, Cases → Settings → Visit confirmation). 72 h before a
visit the patient gets: "A reminder of your visit: … Reply 1 to confirm, 2
to change the time or 3 to cancel." Whoever has not answered gets one
repeat 24 h before. Only inside the sending hours (08:00–20:00 by default),
never for a visit booked less than 24 h ahead, and never while the
earlier-slot queue is waiting for the same patient's "TAK".

| Answer                                       | What happens                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| 1, "Tak, będę", "yes"                        | confirmed; a thank-you; nothing for the desk                           |
| 2, "przełóżmy", "później?"                   | "the desk will offer a new time; until then your visit stands"; a case |
| 3, "odwołuję", "nie przyjdę"                 | "we have your request; the desk will confirm"; a case                  |
| "spóźnię się"                                | a thank-you; a case for the desk                                       |
| a question ("tak, ale czy mam skierowanie?") | not an answer: it goes on to the cases as usual                        |
| silence                                      | **nothing** — the visit stays booked and shows as "awaiting a reply"   |
| the SMS did not go out                       | `failed` — shown apart from silence, so the desk calls                 |

The engine never cancels or moves a visit. Where PRM Core holds the
schedule, the desk cancels a visit from the case with one button: the
patient is told, the case closes, and the earlier-slot queue takes the
freed slot on its next run. With a booking system, the desk cancels there.

**A doctor's substitute** (Cases → Settings → doctors' contacts). When the
doctor answers 2 or stays silent past the reminder, the question goes to
the substitute (header, 1/2/3, as usual), and only then to the desk.

**The emergency number** follows the installation's market: 112 with
`PRM_LOCALE=pl`, 911 with `en`. A clinic elsewhere sets its own in the
cases' settings.

**The dashboard** (`src/lib/dashboard/overview.server.ts`) answers, from
the database and for the last 30 days: how visits are confirmed (each
answer, effectiveness = confirmed of delivered, median time to reply); the
slot queue now (patients waiting, free slots, offers out) and what it did
(freed, filled by the queue, filled otherwise, lost, effectiveness, days
gained); patients' questions by kind and by doctor; how many patient
messages the agent handled with no person involved; patients. Plus today
and tomorrow, and what is overdue, with its owner. Campaigns, sends and
contacts' activity are in Reports → Marketing; the nightly signals on the
PRM_Agent page, where the no-show list shows a level and the reasons to
call, not a bare percentage.
