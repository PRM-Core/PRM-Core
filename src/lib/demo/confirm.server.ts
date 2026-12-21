import { and, eq, gt, like, lte, ne } from "drizzle-orm";
import { getDb } from "../db/client.server";
import { appSettings, contacts, contactVisits, type VisitConfirmStatus } from "../db/schema";
import { recordInboundMessage } from "../inbox/inbox.server";
import { saveConfirmSettings } from "../visits/confirm.server";
import { INTENT_TITLES } from "../visits/confirm";
import { openDeskCase } from "../cases/engine.server";
import { SYNTHETIC_PHONE_PREFIX, hashUnit } from "./synthetic";
import { demoText } from "./language";

/**
 * Visit confirmation in the demo: switched on, thirty days of answers behind
 * it (so the dashboard has numbers), a few requests waiting for the desk —
 * and, in `answerConfirmations`, patients who answer the live requests the
 * engine sends, by a fate fixed by the visit.
 *
 * The history is written straight into the visits, as the engine would have
 * left them; the live answers go through the product's own entrance (the
 * inbox), so a visitor sees what a clinic would.
 */

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** About what clinics report for SMS confirmation: most confirm, some are silent, a few change. */
function fateOf(visitId: string): Exclude<VisitConfirmStatus, ""> {
  const u = hashUnit(`confirm-fate:${visitId}`);
  if (u < 0.64) return "confirmed";
  if (u < 0.8) return "asked";
  if (u < 0.87) return "change";
  if (u < 0.92) return "cancel";
  if (u < 0.96) return "late";
  return "failed";
}

const WORDS: Record<"change" | "cancel" | "late", () => string> = {
  change: () =>
    demoText(
      "Nie dam rady tego dnia, czy można przełożyć?",
      "I can't make that day, can we move it?",
    ),
  cancel: () => demoText("Muszę odwołać wizytę, przepraszam.", "I have to cancel, sorry."),
  late: () => demoText("Spóźnię się ok. 10 minut.", "I'll be about 10 minutes late."),
};

export async function seedConfirmations(now: number): Promise<void> {
  const db = getDb();
  await db.delete(appSettings).where(eq(appSettings.key, "visits.confirm"));
  await saveConfirmSettings({ enabled: true });

  const visits = await db
    .select({ visit: contactVisits })
    .from(contactVisits)
    .innerJoin(contacts, eq(contacts.id, contactVisits.contactId))
    .where(
      and(
        gt(contactVisits.startsAt, now - 30 * DAY),
        lte(contactVisits.startsAt, now + 72 * HOUR),
        ne(contactVisits.consentDialog, "earlier"),
        like(contacts.phone, `${SYNTHETIC_PHONE_PREFIX}%`),
      ),
    );
  let deskCases = 0;
  for (const { visit: v } of visits) {
    const startsAt = v.startsAt ?? now;
    const askedAt = Math.max(v.createdAt, startsAt - 72 * HOUR);
    // Booked a moment before the visit, or not asked yet: as the engine would leave it.
    if (startsAt - v.createdAt < 24 * HOUR || askedAt > now) continue;
    const upcoming = startsAt > now && v.systemStatus === "booked";
    let fate = v.systemStatus === "cancelled" ? "cancel" : fateOf(v.id);
    // A past visit that took place was not "asked to cancel".
    if (!upcoming && v.systemStatus === "completed" && (fate === "cancel" || fate === "change"))
      fate = "confirmed";
    const answeredAt =
      fate === "asked" || fate === "failed"
        ? null
        : Math.min(now - MIN, askedAt + (5 + hashUnit(`confirm-when:${v.id}`) * 360) * MIN);
    await db
      .update(contactVisits)
      .set({ confirmStatus: fate, confirmAskedAt: askedAt, confirmAnsweredAt: answeredAt })
      .where(eq(contactVisits.id, v.id));
    // Upcoming requests the desk has to act on: a case each, at most three.
    if (upcoming && answeredAt && (fate === "change" || fate === "cancel" || fate === "late")) {
      if (deskCases >= 3) continue;
      deskCases++;
      await openDeskCase({
        contactId: v.contactId,
        visitId: v.id,
        title: INTENT_TITLES()[fate],
        body: WORDS[fate](),
        channel: "sms",
        inboxMessageId: null,
        note: demoText(
          "Odpowiedź na potwierdzenie wizyty. Pacjent dostał potwierdzenie przyjęcia prośby; wizyta pozostaje w grafiku, dopóki rejestracja jej nie zmieni.",
          "A reply to the visit confirmation. The patient has been told the request was received; the visit stays in the schedule until the front desk changes it.",
        ),
        topic: fate === "late" ? "late" : "reschedule",
        // Fresh for the visitor: a request that came in a few minutes ago, not one long overdue.
        at: now - (4 + deskCases * 3) * MIN,
      });
    }
  }
}

/**
 * The simulator's patients answer the live requests: most within the hour,
 * some never (silence keeps the visit booked). At most three a step.
 */
export async function answerConfirmations(now: number): Promise<number> {
  const db = getDb();
  const waiting = await db
    .select({ visit: contactVisits })
    .from(contactVisits)
    .innerJoin(contacts, eq(contacts.id, contactVisits.contactId))
    .where(
      and(
        eq(contactVisits.confirmStatus, "asked"),
        eq(contactVisits.systemStatus, "booked"),
        gt(contactVisits.startsAt, now),
        gt(contactVisits.confirmAskedAt, now - DAY),
        like(contacts.phone, `${SYNTHETIC_PHONE_PREFIX}%`),
      ),
    )
    .limit(50);
  let answered = 0;
  for (const { visit: v } of waiting) {
    if (answered >= 3) break;
    const u = hashUnit(`confirm-live:${v.id}`);
    if (u >= 0.85) continue; // silent
    const delay = (3 + hashUnit(`confirm-live-when:${v.id}`) * 40) * MIN;
    if (now < (v.confirmAskedAt ?? now) + delay) continue;
    const body =
      u < 0.4
        ? "1"
        : u < 0.62
          ? demoText("Tak, będę", "Yes, I'll be there")
          : u < 0.72
            ? "2"
            : u < 0.78
              ? "3"
              : WORDS.late();
    await recordInboundMessage({
      contactId: v.contactId,
      channel: "sms",
      subject: "SMS",
      body,
      source: "sms",
      externalId: `demo-confirm-${v.id}`,
      occurredAt: now,
    });
    answered++;
  }
  return answered;
}
