/**
 * The schedule as the queue engine sees it — the one place that knows whose
 * calendar a visit lives in. The engine asks two things: is this slot still
 * free, and move this visit into it. It never learns how.
 *
 * Adapters:
 *   - `local`  — the visits kept by this installation (the demo, and clinics
 *                that book through the webhook only); writes by itself,
 *   - `manual` — a booking system this product only reads: the reception moves
 *                the visit there and confirms it here,
 *   - `fhir`   — HL7 FHIR R4 (`fhir/provider.ts`): the mapping and the calls,
 *                not connected to any real system yet.
 */

export interface ScheduleSlot {
  /** The freed visit, or a synthetic id for a slot the reception added by hand. */
  visitId: string;
  doctor: string;
  service: string;
  location: string;
  startsAt: number;
  durationMin: number | null;
}

export interface MoveRequest {
  /**
   * One per freed slot: sending the same request twice must not book twice.
   * A provider that supports conditional create passes it on as the key.
   */
  idempotencyKey: string;
  slot: ScheduleSlot;
  /** The patient's later visit — the one being moved. */
  visitId: string;
  contactId: string;
  now: number;
}

export type MoveResult =
  { ok: true; newVisitId: string; freedVisitId: string } | { ok: false; error: string };

export interface ScheduleProvider {
  id: string;
  /**
   * Can it write to the schedule. When false the engine stops at "accepted":
   * the reception moves the visit in the booking system and confirms.
   */
  writes: boolean;
  /** Is the slot still free — nobody was booked into it past the queue. */
  slotFree(slot: ScheduleSlot): Promise<boolean>;
  /**
   * Moves the visit into the slot as one operation: the new booking and the
   * release of the old one happen together or not at all.
   */
  move(request: MoveRequest): Promise<MoveResult>;
}
