# Demo mode and the simulator

A public demo shows PRM Core working on patients who do not exist. Leads come
in, visits are booked and end, automations send, PRM_Agent finds who needs
attention, and the reports move. None of the patients is real, and nothing
the system "sends" leaves the server.

This document describes the mode the product provides. Where a demo runs, and
under which address, is the installation's business. It belongs in the
installation's own folder, not in this repository.

## Switching it on

```
PRM_DEMO=1
PRM_DEMO_TICK_SECONDS=30   # optional: a simulator step every 30 s (minimum 5)
PRM_DEMO_RESET_HOUR=3      # optional: Warsaw hour of the nightly reset
```

Start it on an **empty database**, with **no integration keys** (SendGrid,
Twilio, booking system, Meta, Canva) and no language model. On the first
engine tick the demo seeds itself, so nothing else needs to run.

One automation answers patients on its own: **"A patient's message — the AI
Agent answers or hands it on"**. When a simulated patient writes, the AI
Agent node answers what the knowledge base answers and sends the rest to the
front desk or the doctor; the reply appears in the inbox and in "Sent in the
demo". It needs a model (with AI off it hands everything to the front desk)
and is limited to 40 model runs a day, so the visitors' budget comes first.

Three upcoming visits start out cancelled and a few patients are on the
waiting list, so PRM_Agent's **Freed slots** tab has slots and candidates
from the first minute; the simulator's cancellations add more through the day.

The clinic's data — its templates, automations, segments, services, knowledge
base and the patients' messages — is written in the installation's language,
`PRM_LOCALE` (`en` by default, or `pl`). A visitor who switches the interface
to the other language sees the interface translated and the clinic's data as
it was written, as in a real installation. A changed `PRM_LOCALE` shows in the
data after the next nightly reset. The patients' names stay Polish in both:
they come from an obviously fictional list, which is what keeps them synthetic.

**Never set `PRM_DEMO` on a clinic's installation.** The nightly reset deletes
patients. As a second line of defence, the reset refuses to run on a database
holding contacts that do not look like sample data. Sample data means
addresses on `example.test`/`example.com`/`example.org` and numbers starting
`+48 000`. A database the demo has already reset is marked as the demo's.

## What changes in demo mode

1. **Nothing is sent.** The e-mail and SMS transports and outgoing webhooks
   record what they would have sent in the demo outbox instead of calling
   SendGrid, Twilio or the receiver. The switch sits inside the transports, so
   every path is covered: automations, campaigns, inbox replies, the agent and
   login codes. The sender address is still required, so a demo shows the same
   errors a clinic would get. The one exception is optional and goes only to
   the operator: the "New Lead - Demo PRM" e-mail (see the entry form below).
2. **A banner** above every page says the data is simulated, when it resets,
   and links to **Sent in the demo** (`/demo`). That page shows the last 100
   messages: e-mails rendered as the patient would see them, SMS texts, and
   webhook bodies. The preview strips the tracking pixel and points tracked
   links straight at their target, so looking at a message never counts as an
   open or a click.
3. **The simulator** runs on the engine clock (below).
4. **The data is reset** every night after `PRM_DEMO_RESET_HOUR`, and at once
   on a database that has never been reset. Accounts, sessions, the
   installation's settings and secrets, the audit trail and the public demo's
   leads survive the reset. Everything else is emptied and seeded again.
5. The supervisor stops flagging missing SendGrid and Twilio keys, since the
   demo needs none.

The demo outbox table (`demo_outbox`) is created on first use. It exists only
on a demo installation, so it has no migration.

## The seed

The seed is shaped so that **every screen has something true to show** from the
first minute:

- about 250 patients and leads with two years of visits across nine fictional
  doctors, eleven services in nine specialties (cardiology, dermatology,
  laryngology, orthopaedics, paediatrics, gynaecology, internal medicine,
  vaccinations) and three sites, each visit with a price and a status;
- **over 500 resolved visits**, so the no-show model trains for real (it needs
  40). No-shows follow a pattern the model can find: booking far ahead, an
  earlier no-show, no SMS consent and an early slot all raise the chance;
- **more no-shows in the last 30 days than in the 30 before**, and fewer e-mail
  opens, which produces the agent's "no-shows rising" and "opens falling"
  recommendations;
- patients due for a **recall**, after **one visit without a second**,
  **drifting**, **seen this week without a word since**, at **high risk of not
  showing up**, and **without a phone**, so every list on PRM_Agent → Lists
  has people on it;
- **eleven segments**, each with members: new patients (30 days), cardiology
  recall (no booking for 12+ months), high no-show risk, leads without a visit
  after 48 h, VIP (5+ visits or 1500 zł+), abandoned bookings, prevention 40+,
  seasonal vaccinations, paediatrics parents, unhappy patients (NPS ≤ 6) and
  Facebook leads;
- **twelve automations with goals**, so the automation list shows live
  conversion: the lead welcome (e-mail, then an SMS and a tag after two days
  without a booking), the visit reminder (e-mail, an SMS if it is not opened
  in two hours), the no-show follow-up offering a new date, the cancellation
  follow-up, NPS after the visit, the NPS answer (detractors tagged for the
  manager and sent an apology, promoters asked for a review), recall per
  specialty, birthday, win-back, the **autumn vaccination campaign split A/B**
  and the **abandoned booking, where an AI Agent node picks the channel**;
- **four weeks of their history**, written the way the engine writes it:
  runs with their paths, the split variants and the agent's choices in the
  engine log, e-mails with opens and clicks, goal events (already processed)
  and the visits they stand for, survey answers with their scores. The
  vaccination test has a verdict (variant B ahead, usually significant), the
  finance view has revenue, the cost of no-shows and of communication, and the
  marketing view has two past campaigns (a newsletter to the 40+ segment and
  an SMS to last season's vaccinated);
- the **send window** (07:00–21:00) and the **marketing cap** (two marketing
  messages a week) set, so both are seen working: marketing waits for the
  morning, reminders and no-show messages go at any hour, and the engine log
  names whom the cap held back;
- an inbox with sixteen conversations (triage tells the urgent ones apart), a
  knowledge base with four entries and three unanswered questions, and
  decisions people made on the agent's recommendations in its decision log.

The **earlier-slot queue** (`docs/AGENT.md`, section 17) is on in the demo:
three in five upcoming visits carry the consent, the three slots the seed
frees have patients to be offered to, and three weeks of freed slots — filled
by SMS, filled by a call, lost for each reason — stand behind the report.
Offers and confirmations land in **Sent in the demo**; a fifth of the offers
is accepted within a quarter of an hour, so a visitor can watch a visit move
and the slot it left go on offer in turn.

After seeding, PRM_Agent's nightly pass runs at once, so the signals, the
model, the recommendations and the brief are ready when the first visitor
arrives.

Window rates (no-shows, opens) are produced by error diffusion, not by a coin
per visit. With about 60 visits a window, coins would let a recommendation
come and go from one night to the next. The seeded history stays within the
last four weeks: the supervisor deletes processed engine events after 30 days,
and a goal is measured from those events.

## The simulator

Every `PRM_DEMO_TICK_SECONDS` one step of a clinic's day happens:

| What                                   | How it enters                                                          |
| -------------------------------------- | ---------------------------------------------------------------------- |
| a lead (Facebook, Google, www)         | the lead webhook's intake (`processLead`), with the form's name        |
| an abandoned online booking            | the lead webhook's intake, tagged — the AI Agent automation takes it   |
| an online or phone booking             | the booking webhook's intake (`processBooking`), new or returning      |
| a visit synced from the booking system | the booking system import (`applyVisits`), by doctor and service IDs   |
| a visit completed                      | as a booking system reports it (`announceVisitState`)                  |
| a no-show                              | the visit stays booked 2 h past its start, then is reported            |
| a cancellation                         | as a booking system reports it                                         |
| an e-mail opened/clicked               | the tracking routes' recorder, on what the engine really sent          |
| an NPS answer                          | as the survey collector records it, a few minutes after the NPS e-mail |
| a patient's reply                      | the inbox (`recordInboundMessage`), often to a message just "sent"     |
| a vaccination campaign invite          | a tag on the patient, which starts the A/B automation                  |
| a vaccination booked                   | the booking webhook, more often after variant B than A                 |
| an answer to an earlier-slot offer     | the inbox, as an SMS: yes, no, something vague — or, mostly, nothing   |
| an answer to the consent question      | the inbox, as an SMS, from a patient the booking system brought in     |
| a patient's question for a doctor      | the inbox, as an SMS, from a patient seen in the last two weeks        |
| a doctor's answer in a case            | `routeInbound`, as the doctor's SMS: 1/2/3, then OK or their own words |

**Cases** (`src/lib/demo/cases.server.ts`) are on in the demo, with the
nine doctors reachable at synthetic numbers (`+48000990001`…) and
addresses, recommendations on the cards of recently seen patients, and a
few days of cases the engine itself wrote: an answer from the knowledge
base, a quote from the recommendations, a doctor's answer, a draft the
desk corrected, an alarm. Waiting for the visitor: a draft, a question just
sent to a doctor, and a number nobody knows. Medical answers go by SMS
(synthetic data only), and the doctors' deadline is an hour, so a reminder
can happen during a visit. A doctor answers a few minutes after each
message — mostly 1, sometimes 2 or 3, sometimes nothing — by a fate fixed
by the case.

**Visit confirmation** (`src/lib/demo/confirm.server.ts`) is on, with 30
days of answers already in the visits (most confirmed, some silent, a few
asking to change or cancel, a few SMS not delivered), so the dashboard has
numbers from the first minute, and up to three requests waiting for the
desk as cases. Patients answer the engine's new requests within the hour —
1, "Tak, będę", 2, 3 or a late notice — and some never do; silence keeps
the visit booked.

The simulator never writes an automation's result itself. The engine, the
automations and PRM_Agent react the way they would in a clinic. A third of
bookings start within the next two and a half hours, so a visitor also sees
visits end and the after-visit automations fire. Whether a visit becomes a
no-show, or a message is opened, is fixed by a hash of its id. A missed or
repeated step changes nothing.

At the default 30 s, something a visitor can see — a lead, a booking, a
reply, an invite — happens about every minute, and the engine's answers
follow in **Sent in the demo**.

## Every identity is synthetic

`src/lib/demo/synthetic.ts` generates people so that none can be real:

- surnames only from a fictional list (Przykładowska, Testowy, Demowski…);
- e-mail addresses on `example.test`, a domain reserved by RFC 2606 that
  never receives mail;
- phone numbers `+48 000 …`, a prefix no Polish operator uses;
- PESEL numbers with a deliberately wrong check digit (the repository's
  boundary check flags only valid ones).

The tests check this over ten thousand generated people, and over every
contact after hours of simulated traffic.

## From the command line

The running application does all of this by itself. The script is for a
reset on demand, or for filling a fresh demo with an hour of traffic before
showing it:

```
PRM_DEMO=1 bun run demo -- --reset        # back to the seed state
PRM_DEMO=1 bun run demo -- --steps 120    # the last hour, replayed at once
PRM_DEMO=1 bun run demo -- --loop         # steps without the application
```

It refuses to run without `PRM_DEMO=1`. What the engine sends in response
happens in the running application's next tick.

## The public demo: an entry form instead of the sign-in

With `PRM_DEMO=1`, `/login` shows a "leave your details" form instead of the
sign-in: first and last name, e-mail, phone with a searchable dial code (+48
by default), position, facility and country, a required consent to process
the data and a separate, unchecked marketing consent. The administrator's
sign-in stays at **`/login?admin`**.

```
PRM_DEMO_CONTROLLER=Operator Demo sp. z o.o.        # the data controller named in the consent
PRM_DEMO_PRIVACY_URL=https://demo.example/privacy   # the privacy policy linked from it
PRM_DEMO_VISITOR_HOURS=8                            # how long a visitor's account and session last
PRM_DEMO_AI_CALLS_PER_VISITOR=20                    # model calls per visitor (0 = none)
```

Without `PRM_DEMO_CONTROLLER` the consent names "the operator of this demo".
Set both: a consent without the controller's name is a weak one.

On submit the server validates everything again, ignores submissions with the
hidden honeypot field filled in (answered like a success, stored nowhere),
and limits one client address to eight entries in fifteen minutes (the
sign-in's own throttle; no CAPTCHA). Then:

- the details go to **`demo_leads`** — one row per e-mail address, with both
  consent texts as the visitor saw them and a visit counter. **The nightly
  reset never empties this table**: it is in the reset's keep list, the reset
  refuses to run if a later edit drops it from there, and it checks after the
  wipe that no lead was lost;
- a **visitor account** is created and signed in without a password. It
  carries a made-up name ("Gość Demo 4A0B") and an address on `demo.invalid`,
  never the visitor's own: the demo is shared, and whatever an account's name
  touches — "edited by" on a segment, an inbox assignee — other visitors see.
  The account expires after `PRM_DEMO_VISITOR_HOURS` and the engine deletes
  it with its sessions.

The operator's administrator sees **Demo leads** (linked from the banner,
`/demo-leads`) with a CSV export; each export is recorded in the audit trail.

### "New Lead - Demo PRM": an e-mail to the operator

Optionally, every submission also sends the operator one e-mail, subject
**New Lead - Demo PRM**, with the visitor's details, whether they are
returning, and a link to `/demo-leads`. Reply-To is the visitor's address, so
answering the notice answers the lead.

```
PRM_DEMO_LEAD_NOTIFY_TO=sales@demo.example   # who gets the notice — only ever this address
PRM_DEMO_SMTP_HOST=smtp.demo.example         # the operator's own mailbox
PRM_DEMO_SMTP_PORT=465                       # 465: TLS; 587: STARTTLS
PRM_DEMO_SMTP_USER=noreply@demo.example
PRM_DEMO_SMTP_PASSWORD=…                     # in .env only, never in a repository
PRM_DEMO_SMTP_FROM=                          # optional; the login by default
```

This is **the one message the demo really sends**, and only to the address in
`PRM_DEMO_LEAD_NOTIFY_TO` — never to an address a visitor typed. It goes over
SMTP from the operator's mailbox, past the demo outbox, because the demo has
no SendGrid key and every other send stays trapped. Without all four
`PRM_DEMO_LEAD_NOTIFY_TO` / `PRM_DEMO_SMTP_HOST` / `_USER` / `_PASSWORD`
there is no notice. It is sent after the lead is stored and never holds up
the visitor; a failure is written to the engine log without the visitor's
details. Check the settings with `bun scripts/demo-powiadomienie-test.ts`,
which sends one notice about an obviously fictional lead.

### What a visitor may do

The role `demo` may use every marketing, engine and PRM_Agent feature: open
patient cards, build segments and automations, schedule campaigns, answer in
the inbox, run reports, use Design Studio — all of it reset every night. It
may not touch users and roles, passwords and second factors, integration keys
and credentials, the audit trail, the contact export or the demo leads, and
nothing that would outlive the reset (statuses, contact fields, consent
wording, custom reports, media, feeds, pop-up settings, senders, the send
window), nor bulk-delete contacts, import lists or upload files.

This is enforced on the server, per server function, in the same two gates
every function carries (`api/require-user.ts`): a visitor may call a function
only when its file is listed as open in `api/visitor-policy.ts` and the
function is not closed there. A file added later is closed to visitors until
somebody lists it, and `visitor-policy.test.ts` fails until every file is
classified and every sensitive-sounding name in an open file was looked at.
The menus hide Integrations, Settings and the account's password and phone
items as a courtesy on top.

### AI in a public demo

A public demo runs **with a live model** — Claude, or a model on your own
GPU (below): the Copilot, the automation and
segment builders, questions on the patient card, "Podsumuj ponownie", the
inbox's suggested reply, Design Studio's creative coder and the agent's
rewrites call it for real. Many visitors share one model, so:

- **One queue in front of the model.** At most `PRM_AI_PARALLEL` completions
  run at once (1 by default — set it to Ollama's `OLLAMA_NUM_PARALLEL`; 4 by
  default on Claude). A
  person's request goes ahead of the engine's own work; the engine's calls
  (triage, agent nodes, the summaries written ahead of a visit) give way after
  15 seconds and fall back on their rules, so automations do not stall.
- **A visible wait.** While a question waits, the screen says so — "PRM_Agent
  is answering others, your question is queued (2nd in line)" — and then
  "writing the answer…". After `PRM_AI_QUEUE_WAIT_SECONDS` (180 by default)
  it gives up with a message that the agent is busy.
- **A budget per visitor.** `PRM_DEMO_AI_CALLS_PER_VISITOR` (20 by default)
  on top of the installation's daily limit; every completion in a visitor's
  request counts, whichever feature asks. Background work counts against
  nobody's budget.
- **Prepared first screens.** The reset plants what the agent produces on its
  own — recommendations with evidence, call lists, the brief, inbox triage,
  the decision log — and **example summaries** for the cards a visitor opens
  first (today's and tomorrow's visits, the high-risk list, the inbox, VIPs).
  They are composed from the patient's data by rules, without a model, and the
  card says so; the background pass replaces them with the model's own for
  today's and tomorrow's patients, and "Podsumuj ponownie" asks the model.
  Nothing pretends to be a model's answer that was not one.
- **A model that does not answer** is reported politely ("PRM_Agent is
  unavailable for a moment, the rest of the demo keeps working"); the reason
  goes to the server log. With `PRM_AI_MODE=off` the demo runs without a model:
  the banner says so, the AI Agent node takes its first path and logs why,
  triage uses its rules, and every other screen works.

### Which model: Claude, or one on your own GPU

**Claude (`PRM_AI_MODE=demo-claude`) — the public demo's default.** The demo's
data is synthetic, so its AI may run on Claude through the Anthropic API, with
no GPU to run. **This mode exists only for the public demo:** without
`PRM_DEMO=1` it is read as `off`, the server log says why, and the settings
screen and the security report flag it — a clinic's PRM_Agent never sends text
outside its network. Even here, every request is pseudonymised first.

```
PRM_DEMO=1
PRM_AI_MODE=demo-claude
ANTHROPIC_API_KEY=<the key — in .env only, never in the repository>
PRM_DEMO_CLAUDE_MODEL=claude-sonnet-5-5   # cheaper: claude-haiku-5-5
PRM_DEMO_AI_DAILY_USD=10                  # hard cap per Warsaw day
PRM_DEMO_AI_CALLS_PER_VISITOR=20
PRM_AI_PARALLEL=4                         # the default with demo-claude
```

A public page now costs money per click, so four limits stand between a
visitor and the bill: the **per-visitor budget**, the installation's **daily
run limit**, a **hard daily dollar cap** (`PRM_DEMO_AI_DAILY_USD`, priced from
each answer's real token usage at Claude's list prices — Sonnet 5.5 $2 / $10,
Haiku 5.5 $0.10 / $0.50 per million input / output tokens; the day's ledger
survives a restart), and — outside the application — **a monthly spend limit
set in the Anthropic Console** for the key's workspace. Set that one too. When
a limit is reached, the features say "the AI limit for today has been used"
and the rest of the demo carries on. The demo banner tells every visitor that
the AI runs on Claude because the data is synthetic, and that in a clinic
PRM_Agent runs on a model inside the clinic's own network.

Claude runs with thinking off where the model allows it (the features ask
short, bounded questions), asks for a tool call where a feature needs one
instead of forcing it (current models reject a forced tool choice), uses
structured output for JSON answers, reads images in Design Studio again, and
retries a safety decline on Anthropic's recommended fallback model.

**A model on your own GPU (`PRM_AI_MODE=local`) — the alternative**, and the
setup a clinic uses. One host runs the application and Ollama:

```
PRM_AI_MODE=local
PRM_AI_LOCAL_URL=http://127.0.0.1:11434/v1
PRM_AI_LOCAL_MODEL=<the model tag pulled into Ollama>
PRM_AI_PARALLEL=1                  # = OLLAMA_NUM_PARALLEL
PRM_AI_QUEUE_WAIT_SECONDS=180
```

## Running the public demo behind a domain

Only the application faces the internet. The address below, `demo.example`,
is a placeholder; the real one, and the server's access details, belong in the
installation's own folder, not in this repository.

1. **A server of its own.** With Claude, a small one does (no GPU; the app
   runs in about 300 MB). With a local model, a GPU (an 11B model in 4-bit
   quantisation fits a 24 GB card with room for a few parallel requests).
   **Never a clinic's installation**, and never a clinic's database: the
   nightly reset deletes patients.
2. **With a local model: Ollama on loopback only.** `OLLAMA_HOST=127.0.0.1:11434` (the systemd
   unit's `Environment=`), `OLLAMA_NUM_PARALLEL` to taste (2–4 on a 24 GB card;
   match `PRM_AI_PARALLEL`), `OLLAMA_KEEP_ALIVE=-1` so the model stays loaded.
   Pull the model once. **The model's port is never exposed**: no firewall
   rule, no proxy route to it. (PRM Core will not use a model address it
   classifies as public anyway: `PRM_AI_MODE=local` is for the perimeter.)
3. **The `.env`**: `PRM_DEMO=1`, the `PRM_DEMO_*` variables above, one of
   the two AI blocks above, `APP_BASE_URL=https://demo.example`, a fresh
   `DATABASE_URL`, `PRM_LOCALE` (`en` or `pl` — the language of the demo's data), and **no
   integration keys** — SendGrid, Twilio, the booking system, Meta, Canva all
   empty.
4. **TLS at a reverse proxy in front of the app only.** With Caddy (see
   `Caddyfile.example`):

   ```
   demo.example {
   	encode zstd gzip
   	reverse_proxy 127.0.0.1:3000
   }
   ```

   Keep the security headers from the example. The application listens on
   loopback too; open only 80 and 443 (with Claude, the server also needs
   outbound HTTPS to `api.anthropic.com`). The throttle reads the client address
   from the last `X-Forwarded-For` entry, which Caddy appends. A model answer
   can take a while in the queue: do not set a short proxy timeout (Caddy's
   default has none).

5. **Create the administrator** as on any installation —
   `bun run db:seed` (in a container: `docker compose exec app bun run db:seed`)
   prints the password once — and sign in at `https://demo.example/login?admin`.
6. Start it. On the first engine tick the demo seeds itself; visitors arrive
   at `https://demo.example/` and land on the entry form. Check
   **Settings → PRM_Agent** for the model's status before the first visitor.

Back up `demo_leads` like any other personal data: it is the one table on a
demo server holding real people.

## Accounts for staff previews

For a guided look without the entry form, give somebody a **preview account**
(role "reporter", read-only), created with
`bun scripts/konto-podgladu.ts --utworz <address> --do <YYYY-MM-DD>`. Without
`--do` it expires tomorrow. It sees every screen, PRM_Agent and Sent in the
demo, and can change nothing. Accounts survive the nightly reset.
