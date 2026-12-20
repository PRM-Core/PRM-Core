/**
 * The schedule kept by this installation: `contact_visits` is the calendar.
 * Used by the demo and by clinics whose visits come in through the booking
 * webhook only. With a booking system connected for reading, the `manual`
 * provider below takes over — writing a visit here that the booking system
 * does not know would create a second, phantom appointment.
 */
import { randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { getDb } from "../db/client.server";
import { contactVisits } from "../db/schema";
import { sameDoctor } from "./candidates";
import type { MoveRequest, MoveResult, ScheduleProvider, ScheduleSlot } from "./schedule-provider";

async function localSlotFree(slot: ScheduleSlot): Promise<boolean> {
  const same = await getDb()
    .select({ id: contactVisits.id, doctor: contactVisits.doctor })
    .from(contactVisits)
    .where(
      and(
        eq(contactVisits.startsAt, slot.startsAt),
        ne(contactVisits.systemStatus, "cancelled"),
        ne(contactVisits.id, slot.visitId),
      ),
    );
  return !same.some((v) => sameDoctor(v.doctor, slot.doctor));
}

export const localScheduleProvider: ScheduleProvider = {
  id: "local",
  writes: true,
  slotFree: localSlotFree,

  async move(request: MoveRequest): Promise<MoveResult> {
    const db = getDb();
    // The key makes a repeated request harmless: the visit it created is found
    // and returned instead of a second one being written.
    const key = `slot-move:${request.idempotencyKey}`;
    const done = await db
      .select({ id: contactVisits.id })
      .from(contactVisits)
      .where(eq(contactVisits.externalId, key))
      .get();
    if (done) return { ok: true, newVisitId: done.id, freedVisitId: request.visitId };

    try {
      const old = await db
        .select()
        .from(contactVisits)
        .where(eq(contactVisits.id, request.visitId))
        .get();
      if (!old || old.systemStatus === "cancelled" || old.contactId !== request.contactId) {
        return { ok: false, error: "visit_gone" };
      }
      if (!(await localSlotFree(request.slot))) return { ok: false, error: "slot_taken" };

      const newVisitId = randomUUID();
      // One batch: the new booking and the release of the old visit are
      // written together or not at all. (Who may move into the slot at all was
      // decided before, by the single conditional UPDATE on the release.)
      await db.batch([
        db.insert(contactVisits).values({
          ...old,
          id: newVisitId,
          externalId: key,
          // The visit keeps what it is (service, price) and takes where and
          // when from the slot.
          doctor: request.slot.doctor || old.doctor,
          location: request.slot.location || old.location,
          startsAt: request.slot.startsAt,
          systemStatus: "booked",
          systemVisitId: null,
          stateEventSent: "",
          // Accepting an earlier slot uses the consent up.
          earlierSlotOptIn: 0,
          sameDayCallOptIn: 0,
          consentDialog: "done",
          offersWithoutResponse: 0,
          lastOfferAt: null,
          createdAt: request.now,
        }),
        db
          .update(contactVisits)
          .set({
            systemStatus: "cancelled",
            // Marked as already announced: the patient did not cancel, so the
            // "your visit was cancelled" automation must not start.
            stateEventSent: "cancelled",
            earlierSlotOptIn: 0,
            sameDayCallOptIn: 0,
          })
          .where(eq(contactVisits.id, old.id)),
      ]);
      return { ok: true, newVisitId, freedVisitId: old.id };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  },
};

/**
 * A booking system this product reads but cannot write to. The slot check
 * still works on what the last synchronisation brought; the move is the
 * reception's, in the booking system.
 */
export const manualScheduleProvider: ScheduleProvider = {
  id: "manual",
  writes: false,
  slotFree: localSlotFree,
  async move(): Promise<MoveResult> {
    return { ok: false, error: "read_only" };
  },
};
