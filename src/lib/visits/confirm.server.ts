/**
 * Visit confirmation by SMS: 72 h before a visit the patient is asked to
 * answer 1 (confirm), 2 (change) or 3 (cancel); whoever did not answer gets
 * one repeat 24 h before. Answers in the patient's own words count too.
 *
 * What the engine does NOT do, on purpose:
 * - **Silence never cancels.** A visit nobody confirmed stays booked; the
 *   dashboard shows it as unconfirmed, nothing more.
 * - **The engine never cancels or moves a visit.** "Change" and "cancel" are
 *   requests: the patient gets an acknowledgement, the front desk gets a case
 *   (when cases are on) and acts in the schedule. Only the schedule decides.
 * - **A failed SMS is not "no answer".** It is marked `failed` so the desk
 *   knows to call.
 */
import { and, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";
import { getDb } from "../db/client.server";
import { appSettings, contacts, contactVisits, type VisitConfirmStatus } from "../db/schema";
import { checkConsent } from "../consent/consent.server";
import { logStep } from "../engine/log.server";
import { withinHours } from "../slots/windows";
import { t } from "../i18n";
import {
  askText,
  cancelText,
  changeText,
  confirmedText,
  INTENT_TITLES,
  lateText,
  normalizeConfirmSettings,
  parseConfirmReply,
  repeatText,
  type ConfirmIntent,
  type ConfirmSettings,
  type VisitFacts,
} from "./confirm";

const SETTINGS_KEY = "visits.confirm";
const HOUR = 60 * 60 * 1000;
/** A reply this long after the last request still counts as an answer to it. */
const ANSWER_WINDOW_MS = 96 * HOUR;
/** Two requests are at least this far apart, whatever the settings say. */
const MIN_GAP_MS = 6 * HOUR;
const RUN_EVERY_MS = 5 * 60 * 1000;
const BATCH = 200;

type VisitRow = typeof contactVisits.$inferSelect;
type ContactRow = typeof contacts.$inferSelect;

export async function getConfirmSettings(): Promise<ConfirmSettings> {
  const row = await getDb()
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, SETTINGS_KEY))
    .get();
  if (!row) return normalizeConfirmSettings(undefined);
  try {
    return normalizeConfirmSettings(JSON.parse(row.value));
  } catch {
    return normalizeConfirmSettings(undefined);
  }
}

export async function saveConfirmSettings(input: unknown): Promise<ConfirmSettings> {
  const settings = normalizeConfirmSettings(input);
  const value = JSON.stringify(settings);
  await getDb()
    .insert(appSettings)
    .values({ key: SETTINGS_KEY, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } });
  return settings;
}

const facts = (v: VisitRow): VisitFacts => ({
  startsAt: v.startsAt ?? 0,
  doctor: v.doctor,
  title: v.title,
});

/** Sends one SMS to the patient and records it in the inbox. False = it did not go out. */
async function smsTo(contact: ContactRow, body: string): Promise<boolean> {
  if (!contact.phone) return false;
  if (!checkConsent(contact, "sms", "administrative").allowed) return false;
  try {
    const { caseTransport } = await import("../cases/transport.server");
    await caseTransport().sendSms({ to: contact.phone, body });
  } catch (err) {
    await logStep({
      kind: "error",
      contactId: contact.id,
      message: t("Potwierdzenie wizyty: nie udało się wysłać SMS-a: {err}", {
        err: err instanceof Error ? err.message : String(err),
      }),
    });
    return false;
  }
  const { recordOutboundMessage } = await import("../inbox/inbox.server");
  await recordOutboundMessage({
    contactId: contact.id,
    channel: "sms",
    subject: "SMS",
    body,
    source: "agent",
  });
  return true;
}

async function setStatus(
  visitId: string,
  patch: Partial<
    Pick<VisitRow, "confirmStatus" | "confirmAskedAt" | "confirmRepeatedAt" | "confirmAnsweredAt">
  >,
): Promise<void> {
  await getDb().update(contactVisits).set(patch).where(eq(contactVisits.id, visitId));
}

const upcoming = (now: number) =>
  and(
    eq(contactVisits.systemStatus, "booked"),
    gt(contactVisits.startsAt, now),
    // A queue consent question waiting for "TAK": a "1" now would be ambiguous.
    sql`${contactVisits.consentDialog} NOT IN ('earlier', 'same_day')`,
  );

/**
 * One pass: first requests for visits within `firstHours`, repeats for visits
 * within `repeatHours` whose patient has not answered. Only inside the
 * sending hours. Returns how many SMS went out.
 */
export async function runConfirmations(now = Date.now()): Promise<number> {
  const settings = await getConfirmSettings();
  if (!settings.enabled || !withinHours(now, settings.sendHours)) return 0;
  const db = getDb();
  let sent = 0;

  const firsts = await db
    .select({ visit: contactVisits, contact: contacts })
    .from(contactVisits)
    .innerJoin(contacts, eq(contacts.id, contactVisits.contactId))
    .where(
      and(
        upcoming(now),
        eq(contactVisits.confirmStatus, ""),
        lte(contactVisits.startsAt, now + settings.firstHours * HOUR),
        // Booked a moment ago: the booking itself was the confirmation.
        lte(
          contactVisits.createdAt,
          sql`${contactVisits.startsAt} - ${settings.skipIfBookedWithinHours * HOUR}`,
        ),
      ),
    )
    .orderBy(contactVisits.startsAt)
    .limit(BATCH);
  for (const { visit, contact } of firsts) {
    const ok = await smsTo(contact, askText(facts(visit)));
    await setStatus(visit.id, { confirmStatus: ok ? "asked" : "failed", confirmAskedAt: now });
    if (ok) sent++;
  }

  if (settings.repeatHours > 0) {
    const repeats = await db
      .select({ visit: contactVisits, contact: contacts })
      .from(contactVisits)
      .innerJoin(contacts, eq(contacts.id, contactVisits.contactId))
      .where(
        and(
          upcoming(now),
          eq(contactVisits.confirmStatus, "asked"),
          isNull(contactVisits.confirmRepeatedAt),
          lte(contactVisits.startsAt, now + settings.repeatHours * HOUR),
          lte(contactVisits.confirmAskedAt, now - MIN_GAP_MS),
        ),
      )
      .orderBy(contactVisits.startsAt)
      .limit(BATCH);
    for (const { visit, contact } of repeats) {
      const ok = await smsTo(contact, repeatText(facts(visit)));
      await setStatus(
        visit.id,
        ok ? { confirmRepeatedAt: now } : { confirmStatus: "failed", confirmRepeatedAt: now },
      );
      if (ok) sent++;
    }
  }
  return sent;
}

const STATUS_OF: Record<ConfirmIntent, VisitConfirmStatus> = {
  confirm: "confirmed",
  change: "change",
  cancel: "cancel",
  late: "late",
};

export interface ConfirmReplyResult {
  handled: boolean;
  intent?: ConfirmIntent;
  visitId?: string;
  caseId?: string | null;
}

/**
 * A patient's SMS that may answer a confirmation request. Handled only when
 * the patient has an upcoming visit they were asked about recently and the
 * text reads as an answer; anything else (a question) goes on as usual.
 */
export async function handleConfirmReply(input: {
  contactId: string;
  body: string;
  channel: "sms" | "email";
  inboxMessageId: string | null;
  at?: number;
}): Promise<ConfirmReplyResult> {
  if (input.channel !== "sms") return { handled: false };
  const settings = await getConfirmSettings();
  if (!settings.enabled) return { handled: false };
  const now = input.at ?? Date.now();
  const db = getDb();
  const visit = await db
    .select()
    .from(contactVisits)
    .where(
      and(
        eq(contactVisits.contactId, input.contactId),
        eq(contactVisits.systemStatus, "booked"),
        gt(contactVisits.startsAt, now - 2 * HOUR),
        inArray(contactVisits.confirmStatus, ["asked", "confirmed"]),
        gt(
          sql`coalesce(${contactVisits.confirmRepeatedAt}, ${contactVisits.confirmAskedAt}, 0)`,
          now - ANSWER_WINDOW_MS,
        ),
      ),
    )
    .orderBy(contactVisits.startsAt)
    .limit(1)
    .get();
  if (!visit) return { handled: false };
  const intent = parseConfirmReply(input.body);
  if (!intent) return { handled: false };
  // "Yes" again after a confirmation needs nothing more.
  if (intent === "confirm" && visit.confirmStatus === "confirmed") {
    return { handled: true, intent, visitId: visit.id, caseId: null };
  }
  const contact = await db.select().from(contacts).where(eq(contacts.id, input.contactId)).get();
  if (!contact) return { handled: false };

  await setStatus(visit.id, { confirmStatus: STATUS_OF[intent], confirmAnsweredAt: now });
  const f = facts(visit);
  const ack =
    intent === "confirm"
      ? confirmedText(f)
      : intent === "change"
        ? changeText(f)
        : intent === "cancel"
          ? cancelText(f)
          : lateText();
  await smsTo(contact, ack);
  await logStep({
    kind: "action",
    contactId: contact.id,
    message: t("Potwierdzenie wizyty: odpowiedź pacjenta — {status}.", {
      status: STATUS_LABELS()[STATUS_OF[intent]],
    }),
  });

  let caseId: string | null = null;
  if (intent !== "confirm") {
    const { openDeskCase } = await import("../cases/engine.server");
    const c = await openDeskCase({
      contactId: contact.id,
      visitId: visit.id,
      title: INTENT_TITLES()[intent],
      body: input.body,
      channel: "sms",
      inboxMessageId: input.inboxMessageId,
      note: t(
        "Odpowiedź na potwierdzenie wizyty ({visit}). Pacjent dostał potwierdzenie przyjęcia prośby; wizyta pozostaje w grafiku, dopóki rejestracja jej nie zmieni.",
        {
          visit: [new Date(f.startsAt).toISOString().slice(0, 16).replace("T", " "), f.doctor]
            .filter(Boolean)
            .join(", "),
        },
      ),
      topic: intent === "late" ? "late" : "reschedule",
      at: now,
    });
    caseId = c?.id ?? null;
  }
  return { handled: true, intent, visitId: visit.id, caseId };
}

export const STATUS_LABELS = (): Record<VisitConfirmStatus, string> => ({
  "": t("nie pytano"),
  asked: t("czeka na odpowiedź"),
  confirmed: t("potwierdzona"),
  change: t("prośba o zmianę"),
  cancel: t("prośba o odwołanie"),
  late: t("spóźni się"),
  failed: t("SMS nie doszedł"),
});

export async function maybeRunConfirmations(now = Date.now()): Promise<void> {
  const g = globalThis as unknown as Record<symbol, { lastRunAt: number } | undefined>;
  const key = Symbol.for("prm.visits.confirm");
  const state = (g[key] ??= { lastRunAt: 0 });
  if (now - state.lastRunAt < RUN_EVERY_MS) return;
  state.lastRunAt = now;
  try {
    await runConfirmations(now);
  } catch (err) {
    console.error(t("[PRM Engine] potwierdzanie wizyt nie powiodło się"), err);
  }
}
