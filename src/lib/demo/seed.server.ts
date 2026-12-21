import { randomUUID } from "node:crypto";
import { eq, isNull, like, sql } from "drizzle-orm";
import { getDb } from "../db/client.server";
import {
  appSettings,
  automations,
  contactFieldDefs,
  contactVisits,
  contacts,
  contentItems,
  doctors,
  emailEvents,
  emailSenders,
  emailSends,
  emailSettings,
  engineEvents,
  engineSettings,
  knowledgeEntries,
  knowledgeGaps,
  segments,
  smsSenders,
  smsSends,
} from "../db/schema";
import { makeBlock, type ContentItem } from "../content-builder";
import { renderContentItem } from "../content/content-items.server";
import { saveSnapshot } from "../engine/snapshots.server";
import { markThreadRead, recordInboundMessage, recordOutboundMessage } from "../inbox/inbox.server";
import { warsawDay, warsawWallClockToIso } from "../visits/warsaw-time";
import { logStep } from "../engine/log.server";
import { ensureDemoOutbox } from "./outbox.server";
import {
  BOOKED_ONLINE,
  DEMO_BOOKING_SYSTEM_NAME,
  DEMO_DOCTORS,
  DEMO_DOCTOR_SYSTEM_IDS,
  DEMO_SERVICES,
  DEMO_SITES,
  LEAD_SOURCES,
  PATIENT_REPLIES,
  SERVICE,
  STARTED_ONLINE,
  pickOne,
  pickService,
  rng,
  serviceByTitle,
  syntheticPerson,
  type DemoService,
} from "./synthetic";
import {
  ABANDONED_TAG,
  BOOK_URL,
  CLINIC,
  DEMO_SEGMENTS,
  DEMO_TEMPLATES,
  LEAD_48H_TAG,
  NEW_PATIENT_TAG,
  NPS_FIELD,
  VIP_TAG,
  demoAutomations,
  merge,
  type DemoTemplate,
} from "./scenarios";
import { seedHistory } from "./history.server";
import { t } from "@/lib/i18n";
import { demoText } from "./language";

/**
 * The demo's seed state, and the reset that brings it back.
 *
 * The seed is shaped so that **every screen has something true to show** the
 * moment the demo starts — not a sprinkle of rows, but a history with the
 * patterns PRM_Agent looks for:
 *
 * - visits over two years, with no-shows depending on how far ahead the visit
 *   was booked, earlier no-shows, the hour and SMS consent — so the no-show
 *   model has hundreds of resolved visits and a real signal to learn;
 * - more no-shows in the last 30 days than in the 30 before (the agent's
 *   "no-shows rising" recommendation), and fewer e-mail opens (the open-rate one);
 * - patients due for a recall, after one visit without a second, drifting
 *   away, and seen in the last week without a word since — each agent list;
 * - leads from ads, a filled inbox, a knowledge base with gaps, segments,
 *   and automations that react to everything the simulator does next.
 *
 * Every person is synthetic (`synthetic.ts`). Nothing here sends anything: the
 * history is written straight to the tables, and the engine's event queue is
 * emptied afterwards, so the automations start with tomorrow's patients, not
 * with replaying the seed.
 */

const DAY = 24 * 60 * 60 * 1000;
const DEMO_DB_KEY = "demo.database";
export const PERSON_COUNTER_KEY = "demo.person.next";

/**
 * Tables the reset leaves alone: accounts and sessions (the demo's visitors
 * stay signed in), the installation's own configuration and secrets, and the
 * audit trail. **Everything else is emptied** — a table added in a later
 * release is patient data until someone decides otherwise, so it is wiped by
 * default rather than kept by default.
 */
const KEEP_TABLES = new Set([
  "__drizzle_migrations",
  "users",
  "user_totp",
  "totp_recovery_codes",
  "sessions",
  "login_challenges",
  "trusted_devices",
  "password_resets",
  "app_settings",
  "integration_credentials",
  "audit_log",
  // The public demo's leads: prospective clients, the one real data a demo
  // holds. Checked again after every wipe — see DURABLE_TABLES.
  "demo_leads",
  "engine_settings",
  "ai_settings",
  "lead_webhook_settings",
  "inbox_webhook_settings",
  "webhook_endpoints",
  "canva_connections",
  "meta_connections",
  "sms_settings",
  "contact_statuses",
  "contact_field_defs",
  "consent_defs",
  "custom_reports",
  "tracking_domains",
  "popup_settings",
  "media_files",
  "feeds",
  "feed_rows",
  "treatment_plans",
]);

/**
 * Tables the reset must never empty, whatever happens to `KEEP_TABLES` in a
 * later edit: the wipe refuses to run if one of them is not kept, and
 * `resetDemo` checks after the wipe that the leads are all still there.
 */
export const DURABLE_TABLES = ["demo_leads", "users", "sessions", "audit_log"] as const;

export class DemoResetRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DemoResetRefused";
  }
}

/** Sample addresses — the demo's own, and the lazy seed's of a fresh checkout. */
const sampleEmail = (e: string) => !e || /@example\.(test|com|org)$/i.test(e.trim());
const samplePhone = (p: string) => !p || p.replace(/[\s-]/g, "").startsWith("+48000");

/**
 * The second line of defence against `PRM_DEMO=1` set on the wrong server:
 * the reset deletes patients, so it runs only on a database the demo created
 * (marked on the first reset) or one holding nothing but sample contacts.
 */
export async function assertDemoDatabase(): Promise<void> {
  const db = getDb();
  const marker = await db.select().from(appSettings).where(eq(appSettings.key, DEMO_DB_KEY)).get();
  if (marker?.value === "1") return;
  const people = await db.select({ email: contacts.email, phone: contacts.phone }).from(contacts);
  const real = people.filter((p) => !sampleEmail(p.email) || !samplePhone(p.phone));
  if (real.length > 0) {
    throw new DemoResetRefused(
      t(
        "Reset demo odmówiony: w bazie są kontakty, które nie wyglądają na dane przykładowe ({n}). Tryb demo (PRM_DEMO) uruchamia się na pustej bazie.",
        { n: real.length },
      ),
    );
  }
}

async function setSetting(key: string, value: string): Promise<void> {
  await getDb()
    .insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } });
}

export async function nextPersonNumber(): Promise<number> {
  const db = getDb();
  const row = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, PERSON_COUNTER_KEY))
    .get();
  const n = Number(row?.value) || 1;
  await setSetting(PERSON_COUNTER_KEY, String(n + 1));
  return n;
}

async function countRows(table: string): Promise<number> {
  const row = (await getDb().get(
    sql.raw(`SELECT count(*) AS n FROM "${table.replace(/"/g, '""')}"`),
  )) as { n: number } | undefined;
  return Number(row?.n ?? 0);
}

async function wipe(): Promise<void> {
  const db = getDb();
  const lost = DURABLE_TABLES.filter((name) => !KEEP_TABLES.has(name));
  if (lost.length > 0) throw new Error(`demo reset: would empty ${lost.join(", ")}`);
  await ensureDemoOutbox();
  const rows = (await db.all(
    sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
  )) as { name: string }[];
  const targets = rows.map((r) => r.name).filter((n) => !KEEP_TABLES.has(n));
  // Two passes: a child table emptied after its parent would trip a foreign key.
  let left = targets;
  for (let pass = 0; pass < 3 && left.length > 0; pass++) {
    const failed: string[] = [];
    for (const name of left) {
      try {
        await db.run(sql.raw(`DELETE FROM "${name.replace(/"/g, '""')}"`));
      } catch {
        failed.push(name);
      }
    }
    left = failed;
  }
  if (left.length > 0) throw new Error(`demo reset: could not empty ${left.join(", ")}`);
  // Content seeds of a fresh install come back on their own once their marker is gone.
  await db.delete(appSettings).where(like(appSettings.key, "content-seeded:%"));
  await db.delete(appSettings).where(eq(appSettings.key, "agent.nightly.day"));
}

// ── settings: senders, the engine's window ─────────────────────────────────

export const DEMO_FROM_EMAIL = demoText("recepcja@example.test", "frontdesk@example.test");
export const DEMO_SMS_SENDER = "+48000999000";

async function seedSettings(now: number): Promise<void> {
  const db = getDb();
  const stamp = new Date(now).toISOString();
  const settings = await db.select().from(emailSettings).get();
  if (settings)
    await db
      .update(emailSettings)
      .set({ fromEmail: DEMO_FROM_EMAIL, fromName: CLINIC, updatedAt: stamp })
      .where(eq(emailSettings.id, settings.id));
  else
    await db.insert(emailSettings).values({
      fromEmail: DEMO_FROM_EMAIL,
      fromName: CLINIC,
      updatedAt: stamp,
    });
  await db.insert(emailSenders).values({
    id: "demo-sender",
    name: CLINIC,
    email: "",
    note: "",
    isDefault: 1,
    createdAt: now,
  });
  await db.insert(smsSenders).values({
    id: "demo-sms",
    label: demoText("Rejestracja", "Front desk"),
    value: DEMO_SMS_SENDER,
    kind: "number",
    isDefault: 1,
    createdAt: now,
  });
  // A clinic's settings, so the window and the cap are seen working: marketing
  // waits for 7:00 (reminders and no-show messages are marked to go at any
  // hour), and nobody gets more than two marketing messages a week — the
  // engine log says whom the cap held back.
  const engine = await db.select().from(engineSettings).get();
  const patch = {
    enabled: 1,
    sendFrom: SEND_WINDOW.from,
    sendTo: SEND_WINDOW.to,
    perHourLimit: null,
    perDayLimit: null,
    marketingPerWeek: MARKETING_PER_WEEK,
    updatedAt: stamp,
  };
  if (engine) await db.update(engineSettings).set(patch).where(eq(engineSettings.id, engine.id));
  else await db.insert(engineSettings).values(patch);

  // Unit prices, so the finance view shows what communication cost.
  await setSetting("cost.sms_part_grosze", "9");
  await setSetting("cost.email_per_1000_grosze", "250");

  // The survey's score lands in a contact field the NPS automation branches on.
  await db
    .insert(contactFieldDefs)
    .values({
      key: NPS_FIELD,
      label: demoText("Ocena NPS (0–10)", "NPS score (0–10)"),
      type: "number",
      hint: demoText("Wpisywana przez ankietę po wizycie.", "Filled in by the post-visit survey."),
      sortOrder: 900,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  // The doctors as the booking system knows them — the Lekarze screen and
  // visits synced from the system are named from this table.
  for (const [i, name] of DEMO_DOCTORS.entries()) {
    const services = DEMO_SERVICES.filter((s) => s.doctors.includes(i));
    const specialization = services[0]?.specialization ?? "";
    await db.insert(doctors).values({
      id: `demo-doctor-${i + 1}`,
      systemId: DEMO_DOCTOR_SYSTEM_IDS[i],
      name,
      specialization,
      specKey: specialization.toLowerCase(),
      services: services.map((s) => ({ id: s.systemId, name: s.title })),
      bookingUrl: demoText("https://example.test/rezerwacja", "https://example.test/booking"),
      active: 1,
      createdAt: now,
      updatedAt: now,
    });
  }
}

export const SEND_WINDOW = { from: "07:00", to: "21:00" } as const;
export const MARKETING_PER_WEEK = 2;

// ── templates and automations ──────────────────────────────────────────────

const FOOTER = `<p style="font-size:12px;color:#6b7280">${CLINIC} · ${demoText(
  "dane symulowane, wiadomość nie została wysłana.",
  "simulated data, this message was not sent.",
)} ${merge("unsubscribeLink", demoText("Wypisz się", "Unsubscribe"))}</p>`;

export { DEMO_TEMPLATES, demoAutomations };

/** The content item id of a template — e-mail sends carry it, so opens are counted per message. */
export const templateId = (name: string): string =>
  `demo-tpl-${DEMO_TEMPLATES.findIndex((x) => x.name === name) + 1}`;

function templateItem(tpl: DemoTemplate, i: number, now: number): ContentItem {
  const id = `demo-tpl-${i + 1}`;
  if (tpl.kind === "sms")
    return {
      id,
      kind: "sms",
      name: tpl.name,
      source: "blocks",
      status: "ready",
      blocks: [],
      smsBody: tpl.sms ?? "",
      updatedAt: warsawDay(now),
    };
  return {
    id,
    kind: tpl.kind,
    name: tpl.name,
    source: "blocks",
    status: "ready",
    updatedAt: warsawDay(now),
    blocks: [
      makeBlock("header", {
        logoText: CLINIC,
        tagline: demoText("Dane symulowane", "Simulated data"),
        logoImageUrl: "",
      }),
      makeBlock("heading", { text: tpl.heading ?? tpl.name, align: "left" }),
      makeBlock("text", { html: tpl.text ?? "", align: "left" }),
      makeBlock("button", {
        label: tpl.button ?? demoText("Dalej", "Continue"),
        url: BOOK_URL,
        align: "center",
      }),
      makeBlock("text", { html: FOOTER, align: "center" }),
    ],
  };
}

async function seedTemplates(now: number): Promise<void> {
  const db = getDb();
  for (const [i, tpl] of DEMO_TEMPLATES.entries()) {
    const item = templateItem(tpl, i, now);
    await db.insert(contentItems).values({
      id: item.id,
      kind: item.kind,
      name: item.name,
      source: item.source,
      blocks: item.blocks,
      smsBody: item.smsBody ?? "",
      html: "",
      status: item.status,
      updatedAt: item.updatedAt,
      createdAt: now,
    });
    const rendered = renderContentItem(item);
    await saveSnapshot({
      kind: item.kind,
      name: item.name,
      contentItemId: item.id,
      subject: item.name,
      html: rendered.html,
      smsBody: rendered.smsBody,
      senderId: "",
    });
  }
}

async function seedAutomations(now: number): Promise<void> {
  const db = getDb();
  for (const a of demoAutomations()) {
    await db.insert(automations).values({
      id: a.id,
      name: a.name,
      status: a.active ? "active" : "inactive",
      flow: a.flow,
      goal: a.goal,
      quietHours: a.quietHours,
      reentry: a.reentry,
      ...(a.aiCallsPerDay === undefined ? {} : { aiCallsPerDay: a.aiCallsPerDay }),
      updatedAt: new Date(now).toISOString(),
    });
  }
}

// ── people and their history ───────────────────────────────────────────────

type Outcome = "completed" | "no_show" | "cancelled" | "booked";

export interface Ctx {
  r: () => number;
  now: number;
  counter: number;
  /** Accumulated no-show chance — see insertPerson. */
  noShowDebt: number;
}

/** A Warsaw wall-clock time `days` from `now`, at `hour:minute`. */
export function warsawAt(now: number, days: number, hour: number, minute: number): number {
  const day = warsawDay(now + days * DAY);
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  return Date.parse(warsawWallClockToIso(day, `${hh}:${mm}`));
}

/**
 * The chance a visit ends as a no-show — the pattern the agent's model is
 * meant to find: booked far ahead, an earlier no-show, no SMS reminder
 * possible, an early slot. The last 30 days are worse than before.
 */
export function noShowChance(f: {
  leadDays: number;
  priorNoShows: number;
  consentSms: boolean;
  hour: number;
  recent: boolean;
}): number {
  return (
    (f.recent ? 0.18 : 0.03) +
    (f.leadDays > 14 ? 0.12 : 0) +
    (f.priorNoShows > 0 ? 0.2 : 0) +
    (f.consentSms ? 0 : 0.1) +
    (f.hour < 9 ? 0.06 : 0)
  );
}

interface PersonPlan {
  status: "lead" | "patient";
  createdDaysAgo: number;
  /** Day offsets of visits relative to now (negative = past). */
  visitDays: number[];
  /** Force every past visit to be completed (lists that depend on it). */
  allCompleted?: boolean;
  source?: { source: string; medium: string; campaign: string };
  consentSms?: boolean;
  /** The service of each visit, in `visitDays` order; drawn by popularity when absent. */
  services?: (DemoService | undefined)[];
  tags?: string[];
  /** Fixed outcomes of past visits, in `visitDays` order (oldest first); the chance decides otherwise. */
  outcomes?: (Outcome | undefined)[];
  /** Fixed hour and booking lead time of every visit. */
  hour?: number;
  leadDays?: number;
}

/** Which group a seeded person belongs to — the history picks from the right ones. */
export type Cohort =
  "regular" | "quiet" | "recall" | "one-visit" | "drifting" | "new" | "flu" | "lead" | "abandoned";

export interface Seeded {
  id: string;
  email: string;
  phone: string;
  firstName: string;
  status: string;
  cohort: Cohort;
  lastVisitAt: number | null;
  /** Patient seen in the last week who must not get an inbound message in the seed. */
  quietAfterVisit: boolean;
}

/** Visits as the booking system recorded them: phone or online, a site, a doctor, a price. */
async function insertPerson(
  ctx: Ctx,
  plan: PersonPlan,
  cohort: Cohort,
  quiet = false,
): Promise<Seeded> {
  const { r, now } = ctx;
  const n = ctx.counter++;
  const p = syntheticPerson(r, n);
  const id = `demo-${n}`;
  const consentSms = plan.consentSms ?? r() > 0.15;
  const src = plan.source ?? {
    source: BOOKED_ONLINE,
    medium: demoText("rejestracja", "booking"),
    campaign: "",
  };
  const db = getDb();

  // Visits, oldest first, so "earlier no-shows" is known when the next is decided.
  const order = plan.visitDays.map((d, i) => ({
    d,
    svc: plan.services?.[i],
    fixed: plan.outcomes?.[i],
  }));
  order.sort((x, y) => x.d - y.d);
  const rows: (typeof contactVisits.$inferInsert)[] = [];
  const tags = new Set<string>(plan.tags ?? []);
  let priorNoShows = 0;
  let lastVisitAt: number | null = null;
  let completed = 0;
  let value = 0;
  for (const { d, svc: forced, fixed } of order) {
    const svc = forced ?? pickService(r);
    const doctorIndex = pickOne(r, svc.doctors);
    const hour = plan.hour ?? 8 + Math.floor(r() * 10);
    const startsAt = warsawAt(now, d, hour, pickOne(r, [0, 20, 40]));
    const leadDays = plan.leadDays ?? (r() < 0.55 ? r() * 4 : 4 + r() * 26);
    const bookedAt = Math.min(now - 60_000, startsAt - leadDays * DAY);
    let outcome: Outcome;
    if (startsAt > now) outcome = "booked";
    else if (fixed) outcome = fixed;
    else if (plan.allCompleted) outcome = "completed";
    else if (r() < 0.05) outcome = "cancelled";
    else {
      // Error diffusion, not a coin per visit: the chances add up and every
      // whole one is a no-show. A visit with a high chance still tips it far
      // more often, so the model has a pattern to find, but a window's rate
      // is what its chances say — with ~60 visits a window, coins would let
      // the "no-shows rising" signal come and go from one night to the next.
      ctx.noShowDebt += noShowChance({
        leadDays,
        priorNoShows,
        consentSms,
        hour,
        recent: startsAt > now - 30 * DAY,
      });
      outcome = ctx.noShowDebt >= 1 ? "no_show" : "completed";
      if (outcome === "no_show") ctx.noShowDebt -= 1;
    }
    if (outcome === "no_show") priorNoShows++;
    if (outcome === "completed") {
      lastVisitAt = startsAt;
      completed++;
      value += svc.price;
    }
    tags.add(svc.specialization.toLowerCase());
    const phone = r() < 0.4;
    rows.push({
      id: randomUUID(),
      contactId: id,
      externalId: `demo-${randomUUID()}`,
      title: svc.title,
      doctor: DEMO_DOCTORS[doctorIndex],
      specialization: svc.specialization,
      location: pickOne(r, DEMO_SITES),
      startsAt,
      priceGrosze: svc.price * 100,
      // A no-show stays "booked" — PRM Core infers it from the clock, as from a real system.
      systemStatus: outcome === "no_show" ? "booked" : outcome,
      stateEventSent: outcome === "booked" ? "" : outcome,
      source: phone ? demoText("telefon", "phone") : DEMO_BOOKING_SYSTEM_NAME,
      createdAt: Math.max(bookedAt, now - (plan.createdDaysAgo + 1) * DAY),
    });
  }
  if (plan.source?.source === "Facebook Ads") tags.add("meta-lead");
  // What a clinic tags at sync: its best patients, and who is due for 40+ prevention.
  if (completed >= 5 || value >= 1500) tags.add(VIP_TAG);
  if (plan.status === "patient" && r() < 0.45) tags.add("40+");

  await db.insert(contacts).values({
    id,
    prmId: `PRM-${10000 + n}`,
    firstName: p.firstName,
    lastName: p.lastName,
    email: p.email,
    // A few patients without a phone — one of the no-show model's factors.
    phone: r() < 0.06 ? "" : p.phone,
    pesel: p.pesel,
    segments: [],
    tags: [...tags],
    source: src.source,
    medium: src.medium,
    campaign: src.campaign,
    createdAt: warsawDay(now - plan.createdDaysAgo * DAY),
    status: plan.status,
    consentEmail: r() > 0.05 ? 1 : 0,
    consentSms: consentSms ? 1 : 0,
    consentProfiling: r() > 0.4 ? 1 : 0,
    consentSource:
      plan.status === "lead"
        ? demoText("formularz", "form")
        : demoText("rejestracja online", "online booking"),
    consentUpdatedAt: now - plan.createdDaysAgo * DAY,
    customFields: {},
    externalPatientId: plan.status === "patient" ? 400_000 + n : null,
  });
  for (let i = 0; i < rows.length; i += 100)
    await db.insert(contactVisits).values(rows.slice(i, i + 100));
  return {
    id,
    email: p.email,
    phone: p.phone,
    firstName: p.firstName,
    status: plan.status,
    cohort,
    lastVisitAt,
    quietAfterVisit: quiet,
  };
}

const between = (r: () => number, a: number, b: number) => a + r() * (b - a);
const whole = (r: () => number, a: number, b: number) => Math.floor(between(r, a, b + 1));

async function seedPeople(ctx: Ctx): Promise<Seeded[]> {
  const { r } = ctx;
  const out: Seeded[] = [];
  const flu = serviceByTitle(SERVICE.flu);

  // Regular patients: history, one or two visits in the last two months, some upcoming.
  for (let i = 0; i < 90; i++) {
    const created = whole(r, 120, 700);
    const older = Array.from({ length: whole(r, 1, 5) }, () => -whole(r, 62, created - 1));
    const recent = Array.from({ length: whole(r, 1, 2) }, () => -whole(r, 8, 58));
    const upcoming = r() < 0.35 ? [whole(r, 1, 21)] : [];
    out.push(
      await insertPerson(
        ctx,
        {
          status: "patient",
          createdDaysAgo: created,
          visitDays: [...older, ...recent, ...upcoming],
        },
        "regular",
      ),
    );
  }
  // Seen in the last week, nothing booked, no word since — the front desk's call list.
  for (let i = 0; i < 9; i++) {
    const created = whole(r, 90, 500);
    out.push(
      await insertPerson(
        ctx,
        {
          status: "patient",
          createdDaysAgo: created,
          visitDays: [-whole(r, 70, created - 1), -whole(r, 1, 6)],
          allCompleted: true,
        },
        "quiet",
        true,
      ),
    );
  }
  // Recall due: last visit 13–20 months ago, nothing booked since — cardiology first.
  for (let i = 0; i < 18; i++) {
    const created = whole(r, 450, 900);
    const n = whole(r, 1, 3);
    const cardio = i < 10 ? serviceByTitle(SERVICE.cardiology) : undefined;
    out.push(
      await insertPerson(
        ctx,
        {
          status: "patient",
          createdDaysAgo: created,
          visitDays: Array.from({ length: n }, () => -whole(r, 390, Math.min(600, created - 1))),
          services: Array.from({ length: n }, () => cardio),
          allCompleted: true,
        },
        "recall",
      ),
    );
  }
  // One visit, months ago, never a second.
  for (let i = 0; i < 12; i++) {
    const visit = whole(r, 35, 300);
    out.push(
      await insertPerson(
        ctx,
        {
          status: "patient",
          createdDaysAgo: visit + whole(r, 0, 20),
          visitDays: [-visit],
          allCompleted: true,
        },
        "one-visit",
      ),
    );
  }
  // In the base for a long time, never seen — drifting. Enough of them for
  // the agent's recommendation (DRIFTING_MIN) on its own: the recall cohort
  // gets recall e-mails, and an opened e-mail is a sign of life.
  for (let i = 0; i < 26; i++) {
    out.push(
      await insertPerson(
        ctx,
        { status: "patient", createdDaysAgo: whole(r, 200, 600), visitDays: [] },
        "drifting",
      ),
    );
  }
  // New patients with a first visit coming — some booked far ahead, some without SMS consent.
  for (let i = 0; i < 16; i++) {
    out.push(
      await insertPerson(
        ctx,
        {
          status: "patient",
          createdDaysAgo: whole(r, 0, 25),
          visitDays: [whole(r, 1, 25)],
          consentSms: r() > 0.35,
          tags: [NEW_PATIENT_TAG],
        },
        "new",
      ),
    );
  }
  // Missed a visit before, booked again three weeks ahead for an early slot,
  // no SMS reminder possible — the high-risk list's people, every night.
  for (let i = 0; i < 6; i++) {
    const created = whole(r, 200, 600);
    out.push(
      await insertPerson(
        ctx,
        {
          status: "patient",
          createdDaysAgo: created,
          // The missed visit before both of the agent's 30-day windows, so it
          // feeds the model without tilting "no-shows rising" either way.
          visitDays: [-whole(r, 150, created - 1), -whole(r, 65, 140), whole(r, 18, 26)],
          outcomes: [undefined, "no_show", undefined],
          consentSms: false,
          hour: 8,
          leadDays: 24,
        },
        "regular",
      ),
    );
  }
  // Vaccinated last autumn, nothing this season yet — the vaccination campaign's audience.
  for (let i = 0; i < 14; i++) {
    const created = whole(r, 380, 800);
    out.push(
      await insertPerson(
        ctx,
        {
          status: "patient",
          createdDaysAgo: created,
          visitDays: [-whole(r, 350, 375), -whole(r, 130, 300)],
          services: [flu, undefined],
          allCompleted: true,
        },
        "flu",
      ),
    );
  }
  // Leads from ads and the website, the last two months; those older than two
  // days without a visit carry the welcome flow's tag.
  for (let i = 0; i < 45; i++) {
    const created = whole(r, 0, 60);
    out.push(
      await insertPerson(
        ctx,
        {
          status: "lead",
          createdDaysAgo: created,
          visitDays: [],
          source: pickOne(r, LEAD_SOURCES),
          tags: created > 2 && r() < 0.6 ? [LEAD_48H_TAG] : [],
        },
        "lead",
      ),
    );
  }
  // Started booking online and left halfway.
  for (let i = 0; i < 7; i++) {
    out.push(
      await insertPerson(
        ctx,
        {
          status: "lead",
          createdDaysAgo: whole(r, 0, 6),
          visitDays: [],
          source: { source: STARTED_ONLINE, medium: "www", campaign: "" },
          tags: [ABANDONED_TAG],
        },
        "abandoned",
      ),
    );
  }
  return out;
}

/** Last month's routine traffic, matching the seeded automation history of this month in volume. */
const ROUTINE_EMAILS = 900;
const ROUTINE_SMS = 420;

/** Two months of e-mail and SMS history — fewer opens lately than before. */
async function seedSends(ctx: Ctx, people: Seeded[]): Promise<void> {
  const { r, now } = ctx;
  const db = getDb();
  const reachable = people.filter((p) => p.email);
  const subjects = DEMO_TEMPLATES.filter((x) => x.kind === "email").map((x) => x.name);
  const sends: (typeof emailSends.$inferInsert)[] = [];
  const events: (typeof emailEvents.$inferInsert)[] = [];
  // Opens by error diffusion per window, like no-shows: 30% lately, 48% before.
  const owed = { recent: 0, before: 0 };
  for (let i = 0; i < 180; i++) {
    const who = pickOne(r, reachable);
    const sentAt = now - between(r, 0.2, 59.5) * DAY;
    const token = randomUUID();
    sends.push({ token, toEmail: who.email, subject: pickOne(r, subjects), sentAt });
    const window = sentAt > now - 30 * DAY ? "recent" : "before";
    owed[window] += window === "recent" ? 0.3 : 0.48;
    if (owed[window] >= 1) {
      owed[window] -= 1;
      const openedAt = Math.min(now - 60_000, sentAt + between(r, 0.02, 1.5) * DAY);
      events.push({ id: randomUUID(), token, kind: "open", url: null, occurredAt: openedAt });
      if (r() < 0.35)
        events.push({
          id: randomUUID(),
          token,
          kind: "click",
          url: BOOK_URL,
          occurredAt: Math.min(now - 30_000, openedAt + 60_000),
        });
    }
  }
  // The month before last carried the clinic's usual automation traffic too —
  // without it the finance view would read the seeded history as a sudden
  // tenfold jump in cost. Never to anybody the agent may count as drifting
  // (no visit in half a year): an open is a sign of life.
  const quietCohorts: Cohort[] = ["drifting", "recall", "one-visit"];
  const routine = reachable.filter((p) => !quietCohorts.includes(p.cohort));
  for (let i = 0; i < ROUTINE_EMAILS; i++) {
    const who = pickOne(r, routine);
    const sentAt = now - between(r, 30.5, 59.5) * DAY;
    const token = randomUUID();
    sends.push({ token, toEmail: who.email, subject: pickOne(r, subjects), sentAt });
    owed.before += 0.48;
    if (owed.before >= 1) {
      owed.before -= 1;
      events.push({
        id: randomUUID(),
        token,
        kind: "open",
        url: null,
        occurredAt: sentAt + between(r, 0.02, 1.5) * DAY,
      });
    }
  }
  for (let i = 0; i < sends.length; i += 100)
    await db.insert(emailSends).values(sends.slice(i, i + 100));
  for (let i = 0; i < events.length; i += 100)
    await db.insert(emailEvents).values(events.slice(i, i + 100));

  const phones = people.filter((p) => p.phone);
  const sms: (typeof smsSends.$inferInsert)[] = [];
  for (let i = 0; i < 70 + ROUTINE_SMS; i++) {
    const who = pickOne(r, phones);
    sms.push({
      id: randomUUID(),
      contactId: who.id,
      toPhone: who.phone,
      sender: DEMO_SMS_SENDER,
      body: demoText(
        "Dzień dobry, potwierdzamy rezerwację wizyty w Przychodni Demo.",
        "Hello, we confirm your visit at Demo Clinic.",
      ),
      source: "automation",
      automationId: "demo-auto-confirm",
      sentAt: now - (i < 70 ? between(r, 0.2, 59.5) : between(r, 30.5, 59.5)) * DAY,
    });
  }
  for (let i = 0; i < sms.length; i += 100) await db.insert(smsSends).values(sms.slice(i, i + 100));
}

/** A dozen conversations, a few still unread. Written through the inbox's own functions. */
async function seedInbox(ctx: Ctx, people: Seeded[]): Promise<void> {
  const { r, now } = ctx;
  const candidates = people.filter((p) => !p.quietAfterVisit && p.email && p.phone);
  const chosen = new Set<Seeded>();
  while (chosen.size < 16 && chosen.size < candidates.length) chosen.add(pickOne(r, candidates));
  let i = 0;
  for (const who of chosen) {
    const msg = PATIENT_REPLIES[i++ % PATIENT_REPLIES.length];
    const at = now - between(r, 0.05, 10) * DAY;
    const res = await recordInboundMessage({
      contactId: who.id,
      channel: msg.channel,
      subject: msg.subject,
      body: msg.body,
      source: msg.channel,
      externalId: `demo-seed-${who.id}-${i}`,
      occurredAt: at,
    });
    // Older threads have an answer from the front desk; the newest wait for one.
    if (at < now - 2 * DAY && r() < 0.7) {
      await recordOutboundMessage({
        contactId: who.id,
        channel: msg.channel,
        subject: msg.subject ? `Re: ${msg.subject}` : "",
        body: demoText(
          "Dzień dobry, dziękujemy za wiadomość — rejestracja oddzwoni dziś do 16:00.",
          "Hello, thank you for your message — the front desk will call you back today by 4 p.m.",
        ),
        source: "manual",
        occurredAt: at + between(r, 0.02, 0.3) * DAY,
      });
      await markThreadRead(res.threadId);
    }
  }
}

async function seedKnowledge(now: number): Promise<void> {
  const db = getDb();
  const entries = [
    [
      demoText("Godziny otwarcia", "Opening hours"),
      demoText(
        "Filia Centrum: poniedziałek–piątek 8:00–20:00, sobota 8:00–14:00. Filia Północ i Filia Zachód: poniedziałek–piątek 9:00–18:00.",
        "Downtown branch: Monday–Friday 8 a.m.–8 p.m., Saturday 8 a.m.–2 p.m. North branch and West branch: Monday–Friday 9 a.m.–6 p.m.",
      ),
    ],
    [
      demoText("Płatności", "Payments"),
      demoText(
        "Na miejscu przyjmujemy płatność kartą i gotówką. Ceny konsultacji są podane przy rezerwacji online.",
        "At the clinic we accept card and cash. Consultation prices are shown when you book online.",
      ),
    ],
    [
      demoText("Przygotowanie do USG", "Preparing for an ultrasound"),
      demoText(
        "Przed USG stawu nie trzeba być na czczo. Prosimy zabrać wcześniejsze wyniki badań obrazowych.",
        "There is no need to fast before a joint ultrasound. Please bring any earlier imaging results.",
      ),
    ],
    [
      demoText("Szczepienia przeciw grypie", "Flu shots"),
      demoText(
        "Szczepimy dorosłych i dzieci od 6. miesiąca życia. Kwalifikacja odbywa się na miejscu, tuż przed szczepieniem — nie trzeba osobnej wizyty.",
        "We vaccinate adults and children from 6 months of age. The doctor checks you just before the shot — no separate visit is needed.",
      ),
    ],
  ];
  for (const [title, content] of entries)
    await db
      .insert(knowledgeEntries)
      .values({ id: randomUUID(), title, content, createdAt: now, updatedAt: now });
  const gaps = [
    [
      demoText(
        "Czy przy filii jest parking dla pacjentów?",
        "Is there parking for patients at the branch?",
      ),
      4,
    ],
    [demoText("Czy wyniki badań można dostać mailem?", "Can I get my test results by e-mail?"), 3],
    [demoText("Czy honorujecie skierowania z NFZ?", "Do you accept insurance referrals?"), 2],
  ] as const;
  for (const [question, count] of gaps)
    await db.insert(knowledgeGaps).values({
      id: randomUUID(),
      key: question.toLowerCase(),
      question,
      source: "inbox",
      count,
      status: "open",
      firstAt: now - 6 * DAY,
      lastAt: now - DAY,
    });
}

async function seedSegments(now: number): Promise<void> {
  await getDb()
    .insert(segments)
    .values(
      DEMO_SEGMENTS.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        status: "live" as const,
        definition: s.definition,
        createdAt: now,
        updatedAt: now,
        updatedBy: "PRM Demo",
        permanent: 1,
        expiresAt: null,
      })),
    );
}

/** The tag that puts a demo patient on the waiting list for an earlier date. */
export const DEMO_WAITLIST_TAG = demoText("lista-rezerwowa", "waitlist");

/**
 * Freed slots from the first minute: three upcoming visits are cancelled —
 * each with a doctor who has later visits, so the queue has somebody to
 * offer the slot to — and a few patients with a later visit are on the
 * waiting list. Already announced (`stateEventSent`), so no automation fires
 * for a cancellation that is part of the seed.
 */
async function seedQueue(now: number): Promise<void> {
  const db = getDb();
  const upcoming = (await db.select().from(contactVisits))
    .filter((v) => v.startsAt !== null && v.startsAt > now && v.systemStatus !== "cancelled")
    .sort((a, b) => (a.startsAt as number) - (b.startsAt as number));
  const laterOf = (doctor: string, after: number) =>
    upcoming.filter((v) => v.doctor === doctor && (v.startsAt as number) > after + DAY);
  const cancelled = new Set<string>();
  const doctors = new Set<string>();
  for (const v of upcoming) {
    if (cancelled.size >= 3) break;
    const at = v.startsAt as number;
    // From tomorrow to ten days out, one slot per doctor, somebody to offer it to.
    if (at < now + DAY || at > now + 10 * DAY || doctors.has(v.doctor)) continue;
    if (laterOf(v.doctor, at).filter((x) => x.contactId !== v.contactId).length < 2) continue;
    await db
      .update(contactVisits)
      .set({ systemStatus: "cancelled", stateEventSent: "cancelled" })
      .where(eq(contactVisits.id, v.id));
    cancelled.add(v.id);
    doctors.add(v.doctor);
  }
  // The waiting list: patients whose visit is more than a week away.
  const waiting = [
    ...new Set(
      upcoming
        .filter((v) => !cancelled.has(v.id) && (v.startsAt as number) > now + 7 * DAY)
        .map((v) => v.contactId),
    ),
  ].slice(0, 6);
  for (const id of waiting) {
    const c = await db
      .select({ tags: contacts.tags })
      .from(contacts)
      .where(eq(contacts.id, id))
      .get();
    if (!c) continue;
    await db
      .update(contacts)
      .set({ tags: [...new Set([...(c.tags ?? []), DEMO_WAITLIST_TAG])] })
      .where(eq(contacts.id, id));
  }
}

export interface DemoSeedSummary {
  contacts: number;
  visits: number;
  resolvedVisits: number;
  automations: number;
}

/**
 * Empties the demo and plants the seed again, then runs PRM_Agent's nightly
 * pass so its lists, model, recommendations and brief are ready at once.
 * Throws `DemoResetRefused` on a database that does not look like a demo.
 * The demo's leads (`demo_leads`) are never touched — see DURABLE_TABLES.
 */
export async function resetDemo(
  now = Date.now(),
  seed = Number(warsawDay(now).replace(/-/g, "")),
): Promise<DemoSeedSummary> {
  await assertDemoDatabase();
  const leadsBefore = await countRows("demo_leads");
  await wipe();
  // Belt and braces for the leads: a reset that lost one would lose the only
  // record of a person who asked to be contacted. (Accounts and sessions may
  // expire meanwhile, so only the leads are counted.)
  if ((await countRows("demo_leads")) < leadsBefore)
    throw new Error("demo reset: rows lost from demo_leads");
  await setSetting(DEMO_DB_KEY, "1");
  const ctx: Ctx = { r: rng(seed), now, counter: 1, noShowDebt: 0 };
  await seedSettings(now);
  await seedTemplates(now);
  await seedAutomations(now);
  const people = await seedPeople(ctx);
  await seedSends(ctx, people);
  await seedInbox(ctx, people);
  await seedKnowledge(now);
  await seedSegments(now);
  await setSetting(PERSON_COUNTER_KEY, String(ctx.counter));
  // The seed is history, not news: the automations start with what comes next.
  await getDb().delete(engineEvents);
  // Months of automations, campaigns and surveys — written as the engine
  // writes them, with their events already processed.
  await seedHistory(ctx, people);
  await getDb()
    .update(engineEvents)
    .set({ processedAt: now })
    .where(isNull(engineEvents.processedAt));

  await seedQueue(now);
  // The earlier-slot queue: on, with consents on upcoming visits and a history.
  const { seedSlotQueue } = await import("./slot-queue.server");
  await seedSlotQueue(now);
  // Cases: on, doctors reachable at synthetic numbers, a few days of history.
  const { seedCases } = await import("./cases.server");
  await seedCases(now);

  const { seedConfirmations } = await import("./confirm.server");
  await seedConfirmations(now);

  const { runAgentNightly } = await import("../agent/signals.server");
  await runAgentNightly(now);
  await setSetting("agent.nightly.day", warsawDay(now));
  // Prepared, labelled summaries for the cards a visitor opens first —
  // after the nightly pass, which picks the high-risk patients.
  const { seedExampleSummaries } = await import("./example-summaries.server");
  await seedExampleSummaries(now);

  const db = getDb();
  const visits = await db.select({ s: contactVisits.stateEventSent }).from(contactVisits);
  const summary: DemoSeedSummary = {
    contacts: people.length,
    visits: visits.length,
    resolvedVisits: visits.filter((v) => v.s === "completed" || v.s === "no_show").length,
    automations: demoAutomations().length,
  };
  await logStep({
    kind: "action",
    message: t("Demo: dane przywrócone do stanu początkowego ({n} kontaktów, {v} wizyt).", {
      n: summary.contacts,
      v: summary.visits,
    }),
    detail: { source: "demo-reset" },
  });
  return summary;
}
