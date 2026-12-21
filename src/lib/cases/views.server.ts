import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { getDb } from "../db/client.server";
import {
  caseMessages,
  cases,
  contacts,
  contactVisits,
  doctorContacts,
  patientRecommendations,
  users,
} from "../db/schema";
import type {
  CaseAwaiting,
  CaseCategory,
  CaseMessageRow,
  CaseRow,
  CaseStatus,
  DoctorContactRow,
  PatientRecommendationRow,
} from "../db/schema";
import { getCaseSettings } from "./engine.server";
import type { CaseSettings } from "./settings";

/** What the screens read about cases — never a doctor's number to the patient's side, and the reverse. */

export interface CaseListItem {
  id: string;
  number: number;
  title: string;
  category: CaseCategory;
  status: CaseStatus;
  awaiting: CaseAwaiting;
  contactId: string | null;
  patient: string;
  assigneeType: "agent" | "staff" | "doctor";
  assignee: string;
  dueAt: number | null;
  lastMessageAt: number;
  createdAt: number;
  agentOff: boolean;
  escalated: boolean;
}

export interface CaseMessageView {
  id: string;
  direction: CaseMessageRow["direction"];
  party: CaseMessageRow["party"];
  authorType: CaseMessageRow["authorType"];
  authorName: string;
  channel: CaseMessageRow["channel"];
  body: string;
  status: CaseMessageRow["status"];
  approvedByName: string;
  edited: boolean;
  replaced: boolean;
  note: string;
  createdAt: number;
}

export interface CaseDetail extends CaseListItem {
  messages: CaseMessageView[];
  draft: CaseMessageView | null;
  doctorName: string;
  routingConfidence: number | null;
  routingBasis: string;
  /** For a number shared by several patients: who they may be (first names only). */
  candidates: { id: string; name: string }[];
  /** Shown to the desk only, for an unknown sender. */
  fromAddress: string;
  visit: {
    title: string;
    startsAt: number | null;
    doctor: string;
    systemStatus: string;
    /** The patient's answer to the visit confirmation, when there was one. */
    confirmStatus: string;
  } | null;
  /** The desk may cancel the visit here: PRM Core holds the schedule and the patient asked to cancel. */
  canCancelVisit: boolean;
  recommendations: { id: string; doctor: string; body: string; createdAt: number }[];
}

export interface CaseFilters {
  status?: CaseStatus | "open" | "";
  assigneeType?: "agent" | "staff" | "doctor" | "";
  category?: CaseCategory | "";
  agentOnly?: boolean;
  contactId?: string;
  limit?: number;
}

function view(m: CaseMessageRow): CaseMessageView {
  return {
    id: m.id,
    direction: m.direction,
    party: m.party,
    authorType: m.authorType,
    authorName: m.authorName,
    channel: m.channel,
    body: m.body,
    status: m.status,
    approvedByName: m.approvedByName,
    edited: m.editedFrom !== null && m.authorType === "staff",
    replaced: m.replacedAt !== null,
    note: m.note,
    createdAt: m.createdAt,
  };
}

async function listItems(rows: CaseRow[]): Promise<CaseListItem[]> {
  if (rows.length === 0) return [];
  const db = getDb();
  const contactIds = [...new Set(rows.map((r) => r.contactId).filter((x): x is string => !!x))];
  const people = contactIds.length
    ? await db
        .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName })
        .from(contacts)
        .where(inArray(contacts.id, contactIds))
    : [];
  const person = new Map(people.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()]));
  const staff = await db
    .select({ id: users.id, firstName: users.firstName, lastName: users.lastName })
    .from(users);
  const staffName = new Map(staff.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
  const doctors = await db
    .select({ id: doctorContacts.id, name: doctorContacts.doctorName })
    .from(doctorContacts);
  const doctorName = new Map(doctors.map((d) => [d.id, d.name]));
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    title: r.title,
    category: r.category,
    status: r.status,
    awaiting: r.awaiting,
    contactId: r.contactId,
    patient: r.contactId ? (person.get(r.contactId) ?? "") : "",
    assigneeType: r.assigneeType,
    assignee:
      r.assigneeType === "doctor"
        ? (doctorName.get(r.assigneeId) ?? r.doctorName)
        : r.assigneeType === "staff"
          ? (staffName.get(r.assigneeId) ?? "")
          : "",
    dueAt: r.dueAt,
    lastMessageAt: r.lastMessageAt,
    createdAt: r.createdAt,
    agentOff: r.agentOff === 1,
    escalated: r.escalationStage > 0,
  }));
}

export async function listCases(filters: CaseFilters): Promise<CaseListItem[]> {
  const where = [];
  if (filters.status === "open") where.push(ne(cases.status, "closed"));
  else if (filters.status) where.push(eq(cases.status, filters.status));
  if (filters.assigneeType) where.push(eq(cases.assigneeType, filters.assigneeType));
  if (filters.category) where.push(eq(cases.category, filters.category));
  if (filters.agentOnly) where.push(eq(cases.status, "agent_answered"));
  if (filters.contactId) where.push(eq(cases.contactId, filters.contactId));
  const rows = await getDb()
    .select()
    .from(cases)
    .where(where.length ? and(...where) : undefined)
    .orderBy(
      // Waiting for a person first, then by the time of the last message.
      sql`case when ${cases.status} = 'pending_approval' then 0 when ${cases.status} = 'closed' then 2 else 1 end`,
      desc(cases.lastMessageAt),
    )
    .limit(Math.min(500, filters.limit ?? 200));
  return listItems(rows);
}

/** Cases waiting for the front desk — the number on the menu. */
export async function pendingCaseCount(): Promise<number> {
  const row = await getDb()
    .select({ n: sql<number>`count(*)` })
    .from(cases)
    .where(eq(cases.status, "pending_approval"))
    .get();
  return row?.n ?? 0;
}

export async function loadCase(id: string): Promise<CaseDetail | null> {
  const db = getDb();
  const row = await db.select().from(cases).where(eq(cases.id, id)).get();
  if (!row) return null;
  const [item] = await listItems([row]);
  const messages = await db
    .select()
    .from(caseMessages)
    .where(eq(caseMessages.caseId, id))
    .orderBy(asc(caseMessages.createdAt));
  const draftRow =
    [...messages]
      .reverse()
      .find(
        (m) =>
          m.party === "patient" &&
          (m.status === "draft" || m.status === "approved") &&
          m.replacedAt === null,
      ) ?? null;
  const candidates = row.candidates.length
    ? await db
        .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName })
        .from(contacts)
        .where(inArray(contacts.id, row.candidates))
    : [];
  const visit = row.visitId
    ? await db.select().from(contactVisits).where(eq(contactVisits.id, row.visitId)).get()
    : null;
  const recs: PatientRecommendationRow[] = row.contactId
    ? await db
        .select()
        .from(patientRecommendations)
        .where(eq(patientRecommendations.contactId, row.contactId))
        .orderBy(desc(patientRecommendations.createdAt))
    : [];
  return {
    ...item,
    messages: messages.map(view),
    draft: draftRow ? view(draftRow) : null,
    doctorName: row.doctorName,
    routingConfidence: row.routingConfidence,
    routingBasis: row.routingBasis,
    candidates: candidates.map((c) => ({ id: c.id, name: `${c.firstName} ${c.lastName}`.trim() })),
    fromAddress: row.contactId ? "" : row.fromAddress,
    visit: visit
      ? {
          title: visit.title,
          startsAt: visit.startsAt,
          doctor: visit.doctor,
          systemStatus: visit.systemStatus,
          confirmStatus: visit.confirmStatus,
        }
      : null,
    canCancelVisit:
      !!visit &&
      visit.systemStatus === "booked" &&
      visit.confirmStatus === "cancel" &&
      row.status !== "closed" &&
      (await (await import("../slots/engine.server")).activeScheduleProvider()).writes,
    recommendations: recs.map((r) => ({
      id: r.id,
      doctor: r.doctor,
      body: r.body,
      createdAt: r.createdAt,
    })),
  };
}

/** The patient card's "Communication": every case of the patient with its messages, newest first. */
export async function casesForContact(
  contactId: string,
): Promise<(CaseListItem & { messages: CaseMessageView[] })[]> {
  const items = await listCases({ contactId, limit: 100 });
  if (items.length === 0) return [];
  const msgs = await getDb()
    .select()
    .from(caseMessages)
    .where(
      inArray(
        caseMessages.caseId,
        items.map((i) => i.id),
      ),
    )
    .orderBy(asc(caseMessages.createdAt));
  return items
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((i) => ({
      ...i,
      // The patient's card shows what was said, not the drafts and notes on the way.
      messages: msgs
        .filter(
          (m) =>
            m.caseId === i.id &&
            m.direction !== "internal" &&
            (m.status === "sent" || m.status === "delivered" || m.status === "failed"),
        )
        .map(view),
    }));
}

export interface DoctorContactView {
  id: string;
  doctorName: string;
  phone: string;
  email: string;
  preferredChannel: "sms" | "email";
  smsEnabled: boolean;
  active: boolean;
  /** Who takes this doctor's cases when they decline or do not answer in time. */
  substituteId: string;
}

/**
 * Doctors for the settings: every name the visits carry, with its contact
 * if one was entered.
 */
export async function doctorContactList(): Promise<DoctorContactView[]> {
  const db = getDb();
  const saved = await db.select().from(doctorContacts);
  const names = await db
    .selectDistinct({ doctor: contactVisits.doctor })
    .from(contactVisits)
    .where(ne(contactVisits.doctor, ""));
  const byName = new Map<string, DoctorContactRow>(saved.map((d) => [d.doctorName, d]));
  const all = [...new Set([...saved.map((d) => d.doctorName), ...names.map((n) => n.doctor)])].sort(
    (a, b) => a.localeCompare(b),
  );
  return all.map((name) => {
    const d = byName.get(name);
    return {
      id: d?.id ?? "",
      doctorName: name,
      phone: d?.phone ?? "",
      email: d?.email ?? "",
      preferredChannel: d?.preferredChannel ?? "sms",
      smsEnabled: d ? d.smsEnabled === 1 : true,
      active: d ? d.active === 1 : false,
      substituteId: d?.substituteId ?? "",
    };
  });
}

export async function caseSettingsView(): Promise<CaseSettings> {
  return getCaseSettings();
}
