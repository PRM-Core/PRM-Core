/**
 * The dashboard: five questions a clinic manager asks every morning, counted
 * from the database. Nothing here is estimated or invented — a number with no
 * data behind it is `null` and the screen says so.
 *
 * 1. How does the agent confirm visits, and how well (last 30 days)?
 * 2. The earlier-slot queue: who is in it now, what is being offered, what it filled.
 * 3. Patients' questions for doctors: how many, to whom, of what kind.
 * 4. How many the agent answered on its own.
 * 5. How many patients there are.
 * Plus what the audit asked for on the first screen: today and tomorrow, and
 * what is overdue — the things somebody has to do now.
 */
import { and, count, eq, gte, inArray, isNotNull, lt, ne, or, sql } from "drizzle-orm";
import { getDb } from "../db/client.server";
import {
  caseMessages,
  cases,
  contacts,
  contactVisits,
  slotOffers,
  slotReleases,
  type CaseCategory,
  type VisitConfirmStatus,
} from "../db/schema";
import { startOfWarsawDay } from "../slots/windows";

const DAY = 24 * 60 * 60 * 1000;
export const OVERVIEW_DAYS = 30;

export interface ConfirmStats {
  enabled: boolean;
  /** Visits asked in the window. */
  asked: number;
  byStatus: Record<Exclude<VisitConfirmStatus, "">, number>;
  /** Patients who answered at all / asked; null when nobody was asked. */
  answerRate: number | null;
  /** Confirmed / asked. */
  confirmRate: number | null;
  /** Median minutes from the request to the answer. */
  medianAnswerMinutes: number | null;
}

export interface DayPlan {
  day: "today" | "tomorrow";
  visits: number;
  confirmed: number;
  /** Asked, no answer yet — still booked. */
  waiting: number;
  /** Change, cancel, late or a failed SMS: somebody has to act. */
  needsAction: number;
}

export interface QueueNow {
  enabled: boolean;
  /** Patients with an upcoming visit who agreed to an earlier slot. */
  waiting: number;
  /** Freed slots still being offered, or waiting for the desk to move the visit. */
  openSlots: number;
  /** Offers sent and not answered yet. */
  offersOut: number;
  /** In the window: freed, filled by the queue, filled any way, lost. */
  released: number;
  filledByQueue: number;
  filled: number;
  lost: number;
  /** Filled by the queue / freed slots that ended; null when none ended. */
  fillRate: number | null;
  /** Days the moved patients gained, summed. */
  daysGained: number;
}

export interface DoctorQuestions {
  /** Medical cases (and those from recommendations) still open. */
  open: number;
  /** All patient cases in the window, by kind. */
  byCategory: Record<CaseCategory, number>;
  /** Medical questions in the window, by doctor — the five most asked. */
  byDoctor: { doctor: string; total: number; open: number }[];
}

export interface AgentAnswers {
  enabled: boolean;
  /** Patient cases in the window. */
  cases: number;
  /** Cases where only the agent wrote to the patient. */
  byAgentAlone: number;
  share: number | null;
}

export interface Patients {
  total: number;
  newInWindow: number;
  leads: number;
  /** With a visit still ahead. */
  withUpcomingVisit: number;
}

export interface OverdueCase {
  id: string;
  number: number;
  title: string;
  category: CaseCategory;
  dueAt: number;
  assigneeType: string;
  doctorName: string;
}

export interface Overview {
  days: number;
  confirm: ConfirmStats;
  plan: DayPlan[];
  queue: QueueNow;
  questions: DoctorQuestions;
  agent: AgentAnswers;
  patients: Patients;
  overdue: OverdueCase[];
  overdueTotal: number;
  /** Visits whose confirmation answer needs the desk, today onwards. */
  confirmActions: number;
}

const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const CATEGORIES: CaseCategory[] = [
  "organizational",
  "from_recommendations",
  "medical",
  "alarm",
  "unknown_sender",
];

export async function loadOverview(
  now = Date.now(),
  flags: { confirmEnabled: boolean; queueEnabled: boolean; casesEnabled: boolean },
): Promise<Overview> {
  const db = getDb();
  const since = now - OVERVIEW_DAYS * DAY;
  const today = startOfWarsawDay(now);
  const tomorrow = startOfWarsawDay(today + DAY + 2 * 60 * 60 * 1000);
  const dayAfter = startOfWarsawDay(tomorrow + DAY + 2 * 60 * 60 * 1000);

  // ── 1. confirmations ──────────────────────────────────────────────────────
  const asked = await db
    .select({
      status: contactVisits.confirmStatus,
      askedAt: contactVisits.confirmAskedAt,
      answeredAt: contactVisits.confirmAnsweredAt,
    })
    .from(contactVisits)
    .where(and(ne(contactVisits.confirmStatus, ""), gte(contactVisits.confirmAskedAt, since)));
  const byStatus = { asked: 0, confirmed: 0, change: 0, cancel: 0, late: 0, failed: 0 };
  const answerMinutes: number[] = [];
  for (const v of asked) {
    if (v.status) byStatus[v.status as keyof typeof byStatus]++;
    if (v.answeredAt && v.askedAt) answerMinutes.push((v.answeredAt - v.askedAt) / 60000);
  }
  const answered = byStatus.confirmed + byStatus.change + byStatus.cancel + byStatus.late;
  const reached = asked.length - byStatus.failed;
  const confirm: ConfirmStats = {
    enabled: flags.confirmEnabled,
    asked: asked.length,
    byStatus,
    answerRate: ratio(answered, reached),
    confirmRate: ratio(byStatus.confirmed, reached),
    medianAnswerMinutes: median(answerMinutes),
  };

  // ── today and tomorrow ────────────────────────────────────────────────────
  const soon = await db
    .select({ startsAt: contactVisits.startsAt, status: contactVisits.confirmStatus })
    .from(contactVisits)
    .where(
      and(
        eq(contactVisits.systemStatus, "booked"),
        gte(contactVisits.startsAt, today),
        lt(contactVisits.startsAt, dayAfter),
      ),
    );
  const plan: DayPlan[] = (["today", "tomorrow"] as const).map((day) => {
    const [from, to] = day === "today" ? [today, tomorrow] : [tomorrow, dayAfter];
    const rows = soon.filter((v) => (v.startsAt ?? 0) >= from && (v.startsAt ?? 0) < to);
    return {
      day,
      visits: rows.length,
      confirmed: rows.filter((v) => v.status === "confirmed").length,
      waiting: rows.filter((v) => v.status === "asked").length,
      needsAction: rows.filter((v) => ["change", "cancel", "late", "failed"].includes(v.status))
        .length,
    };
  });
  const [{ n: confirmActions }] = await db
    .select({ n: count() })
    .from(contactVisits)
    .where(
      and(
        eq(contactVisits.systemStatus, "booked"),
        gte(contactVisits.startsAt, today),
        inArray(contactVisits.confirmStatus, ["change", "cancel", "late", "failed"]),
      ),
    );

  // ── 2. the queue ──────────────────────────────────────────────────────────
  const [{ n: waiting }] = await db
    .select({ n: sql<number>`count(distinct ${contactVisits.contactId})` })
    .from(contactVisits)
    .where(
      and(
        eq(contactVisits.earlierSlotOptIn, 1),
        eq(contactVisits.systemStatus, "booked"),
        gte(contactVisits.startsAt, now),
      ),
    );
  const [{ n: openSlots }] = await db
    .select({ n: count() })
    .from(slotReleases)
    .where(inArray(slotReleases.status, ["open", "pending_move"]));
  const [{ n: offersOut }] = await db
    .select({ n: count() })
    .from(slotOffers)
    .where(and(eq(slotOffers.status, "sent"), gte(slotOffers.expiresAt, now)));
  const releases = await db
    .select({
      status: slotReleases.status,
      filledVia: slotReleases.filledVia,
      daysEarlier: slotReleases.daysEarlier,
    })
    .from(slotReleases)
    .where(gte(slotReleases.releasedAt, since));
  const QUEUE_VIA = new Set(["sms", "voicebot", "staff_call"]);
  const filledRows = releases.filter((r) => r.status === "filled");
  const byQueue = filledRows.filter((r) => QUEUE_VIA.has(r.filledVia));
  const lost = releases.filter((r) => r.status === "lost" || r.status === "expired").length;
  const queue: QueueNow = {
    enabled: flags.queueEnabled,
    waiting: Number(waiting),
    openSlots,
    offersOut,
    released: releases.length,
    filledByQueue: byQueue.length,
    filled: filledRows.length,
    lost,
    fillRate: ratio(byQueue.length, filledRows.length + lost),
    daysGained: byQueue.reduce((sum, r) => sum + Math.max(0, r.daysEarlier ?? 0), 0),
  };

  // ── 3. questions for doctors ──────────────────────────────────────────────
  const recent = await db
    .select({
      id: cases.id,
      category: cases.category,
      status: cases.status,
      doctorName: cases.doctorName,
    })
    .from(cases)
    .where(gte(cases.createdAt, since));
  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<
    CaseCategory,
    number
  >;
  const doctorTally = new Map<string, { total: number; open: number }>();
  for (const c of recent) {
    byCategory[c.category] = (byCategory[c.category] ?? 0) + 1;
    if (c.category !== "medical" && c.category !== "from_recommendations") continue;
    if (!c.doctorName) continue;
    const d = doctorTally.get(c.doctorName) ?? { total: 0, open: 0 };
    d.total++;
    if (c.status !== "closed" && c.status !== "agent_answered") d.open++;
    doctorTally.set(c.doctorName, d);
  }
  const [{ n: openQuestions }] = await db
    .select({ n: count() })
    .from(cases)
    .where(
      and(
        inArray(cases.category, ["medical", "from_recommendations"]),
        inArray(cases.status, ["new", "pending_approval", "doctor_offered", "doctor_accepted"]),
      ),
    );
  const questions: DoctorQuestions = {
    open: openQuestions,
    byCategory,
    byDoctor: [...doctorTally.entries()]
      .map(([doctor, v]) => ({ doctor, ...v }))
      .sort((a, b) => b.total - a.total || a.doctor.localeCompare(b.doctor))
      .slice(0, 5),
  };

  // ── 4. answered by the agent alone ────────────────────────────────────────
  const writers = recent.length
    ? await db
        .select({ caseId: caseMessages.caseId, authorType: caseMessages.authorType })
        .from(caseMessages)
        .innerJoin(cases, eq(cases.id, caseMessages.caseId))
        .where(
          and(
            gte(cases.createdAt, since),
            eq(caseMessages.direction, "outbound"),
            eq(caseMessages.party, "patient"),
            eq(caseMessages.status, "sent"),
          ),
        )
    : [];
  const authorsOf = new Map<string, Set<string>>();
  for (const w of writers) {
    const set = authorsOf.get(w.caseId) ?? new Set<string>();
    set.add(w.authorType);
    authorsOf.set(w.caseId, set);
  }
  const patientCases = recent.filter((c) => c.category !== "alarm");
  const alone = patientCases.filter((c) => {
    const a = authorsOf.get(c.id);
    return !!a && a.size === 1 && a.has("agent");
  }).length;
  const agent: AgentAnswers = {
    enabled: flags.casesEnabled,
    cases: patientCases.length,
    byAgentAlone: alone,
    share: ratio(alone, patientCases.length),
  };

  // ── 5. patients ───────────────────────────────────────────────────────────
  const hasVisit = sql`exists (select 1 from ${contactVisits} where ${contactVisits.contactId} = ${contacts.id})`;
  const isPatient = or(and(ne(contacts.status, "lead"), ne(contacts.status, "")), hasVisit);
  const [{ n: total }] = await db.select({ n: count() }).from(contacts).where(isPatient);
  const [{ n: all }] = await db.select({ n: count() }).from(contacts);
  const sinceDay = new Date(since).toISOString().slice(0, 10);
  const [{ n: newInWindow }] = await db
    .select({ n: count() })
    .from(contacts)
    .where(and(isPatient, gte(contacts.createdAt, sinceDay)));
  const [{ n: withUpcomingVisit }] = await db
    .select({ n: sql<number>`count(distinct ${contactVisits.contactId})` })
    .from(contactVisits)
    .where(and(eq(contactVisits.systemStatus, "booked"), gte(contactVisits.startsAt, now)));
  const patients: Patients = {
    total,
    newInWindow,
    leads: all - total,
    withUpcomingVisit: Number(withUpcomingVisit),
  };

  // ── overdue ───────────────────────────────────────────────────────────────
  const overdueWhere = and(
    ne(cases.status, "closed"),
    ne(cases.status, "agent_answered"),
    isNotNull(cases.dueAt),
    lt(cases.dueAt, now),
  );
  const overdueRows = await db
    .select({
      id: cases.id,
      number: cases.number,
      title: cases.title,
      category: cases.category,
      dueAt: cases.dueAt,
      assigneeType: cases.assigneeType,
      doctorName: cases.doctorName,
    })
    .from(cases)
    .where(overdueWhere)
    .orderBy(sql`case ${cases.category} when 'alarm' then 0 else 1 end`, cases.dueAt)
    .limit(5);
  const [{ n: overdueTotal }] = await db.select({ n: count() }).from(cases).where(overdueWhere);

  return {
    days: OVERVIEW_DAYS,
    confirm,
    plan,
    queue,
    questions,
    agent,
    patients,
    overdue: overdueRows.map((r) => ({ ...r, dueAt: r.dueAt ?? now })),
    overdueTotal,
    confirmActions,
  };
}
