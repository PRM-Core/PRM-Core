import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "../db/client.server";
import {
  automationRuns,
  campaigns,
  contactNotes,
  contactVisits,
  contacts,
  emailEvents,
  emailSends,
  engineEvents,
  engineLog,
  marketingTouches,
  smsSends,
} from "../db/schema";
import type { AutomationGraph, AutomationNode } from "../automation-flow";
import { TRIGGER_EVENT_TYPES } from "../engine/runner.server";
import { recordInboundMessage } from "../inbox/inbox.server";
import {
  DEMO_DOCTORS,
  DEMO_SITES,
  BOOKED_ONLINE,
  DEMO_SERVICES,
  NPS_COMMENTS,
  SERVICE,
  pickOne,
  pickService,
  serviceByTitle,
  type DemoService,
} from "./synthetic";
import {
  BOOK_URL,
  CLINIC,
  DEMO_SEGMENTS,
  DEMO_TEMPLATES,
  DETRACTOR_TAG,
  NPS_FIELD,
  PROMOTER_TAG,
  TPL,
  demoAutomations,
  type DemoAutomation,
} from "./scenarios";
import { noShowChance, warsawAt, type Cohort, type Ctx, type Seeded } from "./seed.server";
import { NO_SHOW_GRACE_MS } from "../booking-system/status";
import { t } from "@/lib/i18n";
import { demoText } from "./language";

/**
 * Months of the clinic's past, written the way the engine writes it: runs
 * with the path each patient took, the split variant and the agent's choice
 * in the engine log, every e-mail with its tracking token, opens and clicks,
 * the goal's event (already processed, so nothing fires twice), the visit it
 * stands for, and the patient's survey answer. The reports read these rows
 * exactly as they read a clinic's — the automation list's conversion, the
 * A/B result with its significance, revenue and the cost of no-shows, the
 * campaign table — so a visitor sees numbers with a story behind them from
 * the first minute, not zeros waiting for the simulator.
 *
 * People in the agent's list cohorts (recall due, seen this week, one visit,
 * drifting) never get a visit here: those lists must stay true.
 */

const DAY = 86_400_000;
const MIN = 60_000;

const PROTECTED: Cohort[] = ["quiet", "recall", "one-visit", "drifting"];

/** Who an automation's history runs for. */
const POOLS: Record<string, Cohort[]> = {
  "demo-auto-welcome": ["lead", "new", "abandoned"],
  "demo-auto-confirm": ["regular", "new", "flu"],
  "demo-auto-noshow": ["regular"],
  "demo-auto-cancel": ["regular"],
  "demo-auto-survey": ["regular", "quiet", "flu", "new"],
  "demo-auto-recall-cardio": ["recall", "regular"],
  "demo-auto-recall-derm": ["regular"],
  // Never the drifting: an opened e-mail is a sign of life, and they are the
  // agent's "half a year of silence" list.
  "demo-auto-birthday": ["regular", "flu"],
  "demo-auto-winback": ["one-visit", "recall", "regular"],
  "demo-auto-vaccination": ["regular", "new"],
  "demo-auto-abandoned": ["abandoned", "lead"],
};

/** Conversion of each split variant — B wins, by enough for the test to call it. */
const VARIANT_CONVERSION: Record<string, number> = { a: 0.1, b: 0.34 };
const VARIANT_OPENS: Record<string, number> = { a: 0.36, b: 0.5 };

interface Writer {
  runs: (typeof automationRuns.$inferInsert)[];
  logs: (typeof engineLog.$inferInsert)[];
  sends: (typeof emailSends.$inferInsert)[];
  events: (typeof emailEvents.$inferInsert)[];
  sms: (typeof smsSends.$inferInsert)[];
  touches: (typeof marketingTouches.$inferInsert)[];
  engineEvents: (typeof engineEvents.$inferInsert)[];
  visits: (typeof contactVisits.$inferInsert)[];
  tags: Map<string, Set<string>>;
}

const smsText = (template: string, firstName: string) =>
  (DEMO_TEMPLATES.find((x) => x.name === template)?.sms ?? template).replace(
    "{{firstName}}",
    firstName,
  );

const templateIdOf = (name: string) =>
  `demo-tpl-${DEMO_TEMPLATES.findIndex((x) => x.name === name) + 1}`;

const segmentName = (id: string) => DEMO_SEGMENTS.find((x) => x.id === id)?.name ?? id;

function nextNode(graph: AutomationGraph, from: string, handle: string): AutomationNode | null {
  const e = graph.edges.find(
    (x) =>
      x.source === from && (x.sourceHandle === handle || (handle === "out" && !x.sourceHandle)),
  );
  return e ? (graph.nodes.find((n) => n.id === e.target) ?? null) : null;
}

/** The service a goal's filter asks for, or any. */
function goalService(a: DemoAutomation, r: () => number): DemoService {
  const want = (a.goal?.config?.service ?? "").toLowerCase();
  if (!want) return pickService(r);
  return DEMO_SERVICES.find((s) => s.title.toLowerCase().includes(want)) ?? pickService(r);
}

function addVisit(
  w: Writer,
  ctx: Ctx,
  contactId: string,
  svc: DemoService,
  bookedAt: number,
): void {
  const { r, now } = ctx;
  // Booked as far ahead, and as often without SMS consent, as the seed's
  // visits — the same risk mix, so the recent no-show rate stays the seed's.
  const leadDays = 1 + r() * 20;
  const consentSms = r() > 0.15;
  const hour = 8 + Math.floor(r() * 10);
  const startsAt = warsawAt(bookedAt, Math.round(leadDays), hour, pickOne(r, [0, 20, 40]));
  // A past visit ends the way the seed's do — by the same no-show chance, so
  // the model keeps learning one pattern, not two.
  let state: "booked" | "completed" | "no_show" = "booked";
  if (startsAt < now - NO_SHOW_GRACE_MS) {
    ctx.noShowDebt += noShowChance({
      leadDays,
      priorNoShows: 0,
      consentSms,
      hour,
      recent: startsAt > now - 30 * DAY,
    });
    state = ctx.noShowDebt >= 1 ? "no_show" : "completed";
    if (state === "no_show") ctx.noShowDebt -= 1;
  } else if (startsAt < now) return;
  w.visits.push({
    id: randomUUID(),
    contactId,
    externalId: `demo-hist-${randomUUID()}`,
    title: svc.title,
    doctor: DEMO_DOCTORS[pickOne(r, svc.doctors)],
    specialization: svc.specialization,
    location: pickOne(r, DEMO_SITES),
    startsAt,
    priceGrosze: svc.price * 100,
    systemStatus: state === "no_show" ? "booked" : state,
    stateEventSent: state === "booked" ? "" : state,
    source: BOOKED_ONLINE,
    createdAt: bookedAt,
  });
}

/** One run of an automation through its graph, with everything the engine would have written. */
function writeRun(
  w: Writer,
  ctx: Ctx,
  a: DemoAutomation,
  who: Seeded,
  startedAt: number,
  choose: { variant?: string; branch?: string; aiPath?: string; converted: boolean },
): string[] {
  const { r, now } = ctx;
  const runId = randomUUID();
  const graph = a.flow;
  const path: string[] = [];
  let node: AutomationNode | null = graph.nodes.find((n) => n.kind === "trigger") ?? null;
  let at = startedAt;
  const base = { runId, automationId: a.id, contactId: who.id };
  const log = (n: AutomationNode, kind: string, message: string, detail: Record<string, string>) =>
    w.logs.push({ id: randomUUID(), ...base, nodeId: n.id, kind, message, detail, createdAt: at });
  const marketing = (n: AutomationNode) => (n.config?.sendMode ?? "") !== "Administracyjny";

  const email = (n: AutomationNode, template: string, subject: string, openRate: number) => {
    if (!who.email) return false;
    const token = randomUUID();
    w.sends.push({
      token,
      toEmail: who.email,
      subject,
      contentItemId: templateIdOf(template),
      sentAt: at,
    });
    log(
      n,
      "action",
      t("Wysłano {v0} „{subject}” na {email}.", { v0: "e-mail", subject, email: who.email }),
      {
        template,
        token,
      },
    );
    if (marketing(n))
      w.touches.push({
        id: randomUUID(),
        contactId: who.id,
        channel: "email",
        source: "automation",
        automationId: a.id,
        sentAt: at,
      });
    // Fewer opens in the last 30 days than before — the agent's "opens
    // falling" recommendation reads the same trend from these rows.
    const opened = r() < openRate * (at > now - 30 * DAY ? 0.6 : 1.1);
    if (opened) {
      const openAt = Math.min(now - MIN, at + (5 + r() * 600) * MIN);
      w.events.push({ id: randomUUID(), token, kind: "open", url: null, occurredAt: openAt });
      if (r() < 0.3)
        w.events.push({
          id: randomUUID(),
          token,
          kind: "click",
          url: BOOK_URL,
          occurredAt: Math.min(now - 30_000, openAt + 2 * MIN),
        });
    }
    return opened;
  };
  const sms = (n: AutomationNode, template: string) => {
    if (!who.phone) return;
    w.sms.push({
      id: randomUUID(),
      contactId: who.id,
      toPhone: who.phone,
      sender: "+48000999000",
      body: smsText(template, who.firstName),
      source: "automation",
      automationId: a.id,
      sentAt: at,
    });
    log(
      n,
      "action",
      t("Wysłano SMS na {phone} (nadawca „{value}”).", { phone: who.phone, value: "Rejestracja" }),
      {
        template,
      },
    );
    if (marketing(n))
      w.touches.push({
        id: randomUUID(),
        contactId: who.id,
        channel: "sms",
        source: "automation",
        automationId: a.id,
        sentAt: at,
      });
  };

  for (let guard = 0; node && guard < 20; guard++) {
    path.push(node.id);
    let handle = "out";
    const cfg = node.config ?? {};
    if (node.kind === "action" && node.key === "send_email")
      email(node, cfg.template ?? "", cfg.subject || cfg.template || "", 0.42);
    else if (node.kind === "action" && node.key === "send_sms") sms(node, cfg.template ?? "");
    else if (node.kind === "action" && node.key === "change_tags") {
      const set = w.tags.get(who.id) ?? new Set<string>();
      set.add(cfg.tag ?? "");
      w.tags.set(who.id, set);
      log(node, "action", t("Dodano tag „{tag}”.", { tag: cfg.tag ?? "" }), {});
    } else if (node.kind === "action" && node.key === "end_process") {
      log(node, "action", t("Koniec procesu."), {});
      break;
    } else if (node.kind === "fallback") {
      const opened = email(node, cfg.emailTemplate ?? "", cfg.subject || "", 0.55);
      if (!opened) {
        at += (node.amount ?? 2) * 60 * MIN;
        sms(node, cfg.smsTemplate ?? "");
      }
    } else if (node.kind === "delay") {
      at +=
        (node.amount ?? 1) * (node.unit === "days" ? DAY : node.unit === "hours" ? 60 * MIN : MIN);
    } else if (node.kind === "wait") {
      handle = choose.converted ? "event" : "timeout";
      at += choose.converted ? r() * (node.amount ?? 1) * DAY : (node.amount ?? 1) * DAY;
      log(
        node,
        "condition",
        handle === "event"
          ? t("Pacjent umówił wizytę — ścieżka „zdarzenie”.")
          : t("Brak rezerwacji w ciągu 2 dni — ścieżka „limit czasu”."),
        {
          branch: handle,
        },
      );
    } else if (node.kind === "split") {
      const variant = node.variants?.find((v) => v.id === choose.variant) ?? node.variants?.[0];
      handle = variant?.id ?? "out";
      log(
        node,
        "condition",
        t("Split: wariant „{label}” ({weight}/{total}).", {
          label: variant?.label ?? "",
          weight: variant?.weight ?? 0,
          total: 100,
        }),
        { variant: variant?.label ?? "", weight: String(variant?.weight ?? 0) },
      );
      // The variant's own message, with its own open rate.
      const next = nextNode(graph, node.id, handle);
      if (next?.key === "send_email") {
        path.push(next.id);
        email(
          next,
          next.config?.template ?? "",
          next.config?.subject ?? "",
          VARIANT_OPENS[handle] ?? 0.4,
        );
        node = nextNode(graph, next.id, "out");
        continue;
      }
    } else if (node.kind === "path") {
      handle = choose.branch ?? node.branches?.[node.branches.length - 1]?.id ?? "out";
      const label = node.branches?.find((b) => b.id === handle)?.label ?? "";
      log(node, "condition", t("Rozgałęzienie: odnoga „{label}”.", { label }), { branch: handle });
    } else if (node.kind === "aiAgent") {
      handle = choose.aiPath ?? node.paths?.[0]?.id ?? "out";
      const label = node.paths?.find((p) => p.id === handle)?.label ?? "";
      log(
        node,
        "agent",
        t("Agent AI wybrał ścieżkę „{label}”: {why}", {
          label,
          why: aiReason(handle),
        }),
        { path: handle },
      );
    }
    at += MIN;
    node = nextNode(graph, node.id, handle);
  }
  w.runs.push({
    id: runId,
    automationId: a.id,
    contactId: who.id,
    currentNodeId: path[path.length - 1] ?? null,
    status: "completed",
    path,
    startedAt,
    endedAt: Math.min(now - MIN, at),
  });
  return path;
}

/** Why the agent took each way back — the evidence it states in the log. */
function aiReason(path: string): string {
  if (path === "phone") return t("pacjent nie otworzył żadnego e-maila, a na telefon odpowiadał.");
  if (path === "email")
    return t("otwiera wiadomości i klika w linki — e-mail z linkiem wystarczy.");
  return t("brak otwarć e-maili, jest zgoda na SMS.");
}

/** A survey answer: the score in the contact field, a note, the inbox, the tags. */
async function writeNps(
  w: Writer,
  ctx: Ctx,
  who: Seeded,
  at: number,
): Promise<"detractor" | "passive" | "promoter"> {
  const { r } = ctx;
  const x = r();
  const score =
    x < 0.18 ? Math.floor(r() * 7) : x < 0.42 ? 7 + Math.floor(r() * 2) : 9 + Math.floor(r() * 2);
  const kind = score <= 6 ? "detractor" : score <= 8 ? "passive" : "promoter";
  const comment = pickOne(r, NPS_COMMENTS[kind]);
  const db = getDb();
  const row = await db
    .select({ customFields: contacts.customFields })
    .from(contacts)
    .where(eq(contacts.id, who.id))
    .get();
  await db
    .update(contacts)
    .set({ customFields: { ...(row?.customFields ?? {}), [NPS_FIELD]: String(score) } })
    .where(eq(contacts.id, who.id));
  const body = `• ${t("Jak bardzo polecił(a)byś nas znajomym? (0–10)")}\n  ${score}\n• ${t("Co możemy poprawić?")}\n  ${comment}`;
  await db.insert(contactNotes).values({
    id: randomUUID(),
    contactId: who.id,
    text: t("Odpowiedzi z ankiety (pop-up):\n{body}", { body }),
    source: "survey",
    createdAt: at,
  });
  if (kind === "detractor" || r() < 0.15)
    await recordInboundMessage({
      contactId: who.id,
      channel: "survey",
      subject: t("Ankieta"),
      body,
      source: "survey",
      externalId: `demo-nps-${who.id}-${at}`,
      occurredAt: at,
    });
  return kind;
}

async function automationHistory(ctx: Ctx, people: Seeded[], w: Writer): Promise<void> {
  const { r, now } = ctx;
  const autos = demoAutomations();
  const npsBranch = autos.find((a) => a.id === "demo-auto-nps-branch")!;
  for (const a of autos) {
    if (!a.history) continue;
    const cohorts = POOLS[a.id] ?? ["regular"];
    const pool = people.filter((p) => cohorts.includes(p.cohort));
    if (pool.length === 0) continue;
    const unique = a.reentry === "never";
    const order = unique ? [...pool].sort(() => r() - 0.5) : pool;
    const n = unique ? Math.min(a.history.runs, order.length) : a.history.runs;
    const goalType = a.goal ? TRIGGER_EVENT_TYPES[a.goal.key] : undefined;
    for (let i = 0; i < n; i++) {
      const who = unique ? order[i] : pickOne(r, order);
      const vaccination = a.id === "demo-auto-vaccination";
      // Within the last four weeks: the supervisor deletes processed engine
      // events after 30 days, and a goal is measured from those events. The
      // autumn campaign started two weeks or more ago, so its test has a
      // verdict; the others run all the time.
      // During the clinic's day, like the bookings and visits that start runs.
      const startedAt = Math.min(
        now - 10 * MIN,
        warsawAt(
          now,
          -Math.floor(vaccination ? 15 + r() * 12 : r() * 27),
          8 + Math.floor(r() * 11),
          Math.floor(r() * 60),
        ),
      );
      const variant = vaccination ? (r() < 0.5 ? "a" : "b") : undefined;
      const rate = variant ? VARIANT_CONVERSION[variant] : a.history.conversion;
      const goalDays = a.goal?.days ?? 7;
      const hitAt = startedAt + (0.05 + r() * 0.6) * goalDays * DAY;
      let converted = r() < rate && hitAt < now - MIN && !PROTECTED.includes(who.cohort);
      // A survey can only be answered by someone who has an address to get it.
      if (a.goal?.key === "survey_submitted" && !who.email) converted = false;
      const aiPath =
        a.id === "demo-auto-abandoned" ? pickOne(r, ["phone", "email", "sms"]) : undefined;
      writeRun(w, ctx, a, who, startedAt, { variant, aiPath, converted });
      if (!converted || !goalType) continue;

      if (a.goal?.key === "survey_submitted") {
        const kind = await writeNps(w, ctx, who, hitAt);
        w.engineEvents.push({
          id: randomUUID(),
          type: goalType,
          contactId: who.id,
          payload: { answers: "2", first: "" },
          occurredAt: hitAt,
          processedAt: hitAt,
        });
        writeRun(w, ctx, npsBranch, who, hitAt + MIN, { branch: kind, converted: false });
        continue;
      }
      const svc = a.goal?.key === "visit_scheduled" ? goalService(a, r) : pickService(r);
      w.engineEvents.push({
        id: randomUUID(),
        type: goalType,
        contactId: who.id,
        payload: { title: svc.title },
        occurredAt: hitAt,
        processedAt: hitAt,
      });
      if (a.goal?.key === "visit_scheduled") addVisit(w, ctx, who.id, svc, hitAt);
    }
  }
}

/** Two past campaigns — a newsletter to the 40+ segment and an SMS to last season's vaccinated. */
async function campaignHistory(ctx: Ctx, people: Seeded[], w: Writer): Promise<void> {
  const { r, now } = ctx;
  const db = getDb();
  const tagged = await db.select({ id: contacts.id, tags: contacts.tags }).from(contacts);
  const over40 = new Set(tagged.filter((c) => (c.tags ?? []).includes("40+")).map((c) => c.id));

  const newsletterAt = now - 22 * DAY;
  const audience = people.filter((p) => over40.has(p.id) && p.email);
  const newsletterId = "demo-campaign-40plus";
  const newsletterSubject = demoText(
    "Jesienna profilaktyka: pakiet 40+ w nowej cenie",
    "Fall prevention: the 40+ package at a new price",
  );
  const pakiet = serviceByTitle(SERVICE.package40)!;
  for (const who of audience) {
    const token = randomUUID();
    const sentAt = newsletterAt + Math.floor(r() * 40) * MIN;
    w.sends.push({
      token,
      toEmail: who.email,
      subject: newsletterSubject,
      contentItemId: templateIdOf(TPL.newsletter40),
      campaignId: newsletterId,
      sentAt,
    });
    w.touches.push({
      id: randomUUID(),
      contactId: who.id,
      channel: "email",
      source: "campaign",
      campaignId: newsletterId,
      sentAt,
    });
    if (r() < 0.3) {
      const openAt = sentAt + (10 + r() * 900) * MIN;
      w.events.push({ id: randomUUID(), token, kind: "open", url: null, occurredAt: openAt });
      if (r() < 0.27) {
        w.events.push({
          id: randomUUID(),
          token,
          kind: "click",
          url: demoText("https://example.test/pakiet-40", "https://example.test/package-40"),
          occurredAt: openAt + 3 * MIN,
        });
        if (!PROTECTED.includes(who.cohort) && r() < 0.45)
          addVisit(w, ctx, who.id, pakiet, openAt + (0.1 + r() * 6) * DAY);
      }
    }
  }
  const finished = newsletterAt + 45 * MIN;
  await db.insert(campaigns).values({
    id: newsletterId,
    kind: "newsletter",
    templateName: TPL.newsletter40,
    segmentId: "demo-seg-40plus",
    segmentName: segmentName("demo-seg-40plus"),
    subject: newsletterSubject,
    tags: ["newsletter-40plus"],
    scheduledAt: newsletterAt,
    status: "sent",
    audienceCount: audience.length,
    sentCount: audience.length,
    createdAt: newsletterAt - DAY,
    startedAt: newsletterAt,
    finishedAt: finished,
  });

  const smsAt = now - 9 * DAY;
  const flu = people.filter((p) => p.cohort === "flu" && p.phone);
  const smsId = "demo-campaign-flu-sms";
  for (const who of flu) {
    w.sms.push({
      id: randomUUID(),
      contactId: who.id,
      toPhone: who.phone,
      sender: "+48000999000",
      body: demoText(
        `${CLINIC}: ruszyły zapisy na szczepienia przeciw grypie. Odpisz TAK, oddzwonimy.`,
        `${CLINIC}: flu shot bookings are open. Reply YES and we will call you.`,
      ),
      source: "campaign",
      campaignId: smsId,
      sentAt: smsAt,
    });
    w.touches.push({
      id: randomUUID(),
      contactId: who.id,
      channel: "sms",
      source: "campaign",
      campaignId: smsId,
      sentAt: smsAt,
    });
  }
  await db.insert(campaigns).values({
    id: smsId,
    kind: "sms",
    templateName: demoText("Szczepienia — zapisy (SMS)", "Flu shots — bookings open (SMS)"),
    segmentId: "demo-seg-flu",
    segmentName: segmentName("demo-seg-flu"),
    subject: demoText("Zapisy na szczepienia ruszyły", "Flu shot bookings are open"),
    tags: [demoText("sms-szczepienia", "sms-flu-shots")],
    scheduledAt: smsAt,
    status: "sent",
    audienceCount: flu.length,
    sentCount: flu.length,
    createdAt: smsAt - DAY,
    startedAt: smsAt,
    finishedAt: smsAt + 5 * MIN,
  });
}

/** Who decided, in the seeded decision log — a role, not a person. */
const DECIDED_BY = demoText("Rejestracja (demo)", "Front desk (demo)");

/** What the front desk decided on the agent's recommendations — the decision log is not empty on day one. */
function decisions(ctx: Ctx, w: Writer): void {
  const { now } = ctx;
  const who = DECIDED_BY;
  const rows: [number, string, string][] = [
    [
      3.2,
      "accepted",
      t("Lista „recall kardiologiczny” przekazana rejestracji — 9 telefonów na czwartek ({who}).", {
        who,
      }),
    ],
    [
      2.4,
      "accepted",
      t(
        "Szkic SMS-a dla pacjentów z wysokim ryzykiem nieobecności zatwierdzony bez zmian ({who}).",
        {
          who,
        },
      ),
    ],
    [
      1.6,
      "dismissed",
      t(
        "Rekomendacja „spadek otwarć” odłożona: nowa grafika newslettera wchodzi w przyszłym tygodniu ({who}).",
        { who },
      ),
    ],
    [
      0.7,
      "accepted",
      t("Kierunek „triaż wiadomości przez model” włączony na próbę ({who}).", { who }),
    ],
  ];
  for (const [daysAgo, decision, message] of rows)
    w.logs.push({
      id: randomUUID(),
      kind: "agent",
      message,
      detail: { decision, decidedBy: who, source: "agent-insight" },
      createdAt: now - daysAgo * DAY,
    });
}

async function flush(w: Writer): Promise<void> {
  const db = getDb();
  const chunks = async <T>(rows: T[], insert: (part: T[]) => Promise<unknown>) => {
    for (let i = 0; i < rows.length; i += 100) await insert(rows.slice(i, i + 100));
  };
  await chunks(w.runs, (p) => db.insert(automationRuns).values(p));
  await chunks(w.logs, (p) => db.insert(engineLog).values(p));
  await chunks(w.sends, (p) => db.insert(emailSends).values(p));
  await chunks(w.events, (p) => db.insert(emailEvents).values(p));
  await chunks(w.sms, (p) => db.insert(smsSends).values(p));
  await chunks(w.touches, (p) => db.insert(marketingTouches).values(p));
  await chunks(w.engineEvents, (p) => db.insert(engineEvents).values(p));
  await chunks(w.visits, (p) => db.insert(contactVisits).values(p));
  for (const [id, add] of w.tags) {
    const row = await db
      .select({ tags: contacts.tags, status: contacts.status })
      .from(contacts)
      .where(eq(contacts.id, id))
      .get();
    if (!row) continue;
    await db
      .update(contacts)
      .set({ tags: [...new Set([...(row.tags ?? []), ...add])].filter(Boolean) })
      .where(eq(contacts.id, id));
  }
  // A lead whose welcome ended in a booked visit is a patient now.
  const converted = new Set(w.visits.map((v) => v.contactId));
  for (const id of converted)
    await db.update(contacts).set({ status: "patient" }).where(eq(contacts.id, id));
}

export async function seedHistory(ctx: Ctx, people: Seeded[]): Promise<void> {
  const w: Writer = {
    runs: [],
    logs: [],
    sends: [],
    events: [],
    sms: [],
    touches: [],
    engineEvents: [],
    visits: [],
    tags: new Map(),
  };
  await automationHistory(ctx, people, w);
  await campaignHistory(ctx, people, w);
  decisions(ctx, w);
  // Tags the paths gave, before the flush reads them: detractors and promoters.
  for (const [id, set] of w.tags)
    if (set.has(DETRACTOR_TAG) && set.has(PROMOTER_TAG)) set.delete(PROMOTER_TAG);
  await flush(w);
}
