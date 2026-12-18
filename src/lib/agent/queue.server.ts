import { getDb } from "../db/client.server";
import { contacts, contactVisits } from "../db/schema";
import {
  patientQueue,
  type FreedSlot,
  type QueueCandidate,
  type QueueContact,
  type QueueVisit,
} from "./queue";

/**
 * The patient queue read from the database (see `queue.ts`): freed slots
 * with the people worth offering them to, named for the front desk.
 * Computed on every read — a cancellation shows up as soon as it is stored.
 */

export interface QueueCandidateView extends QueueCandidate {
  patient: string;
  prmId: string;
  phone: string;
}
export interface QueueSlotView extends Omit<FreedSlot, "candidates"> {
  candidates: QueueCandidateView[];
}

export async function loadPatientQueue(now = Date.now()): Promise<QueueSlotView[]> {
  const db = getDb();
  const [visits, people] = await Promise.all([
    db
      .select({
        id: contactVisits.id,
        contactId: contactVisits.contactId,
        title: contactVisits.title,
        doctor: contactVisits.doctor,
        specialization: contactVisits.specialization,
        location: contactVisits.location,
        startsAt: contactVisits.startsAt,
        priceGrosze: contactVisits.priceGrosze,
        systemStatus: contactVisits.systemStatus,
      })
      .from(contactVisits),
    db
      .select({
        id: contacts.id,
        firstName: contacts.firstName,
        lastName: contacts.lastName,
        prmId: contacts.prmId,
        phone: contacts.phone,
        tags: contacts.tags,
      })
      .from(contacts),
  ]);
  const person = new Map(people.map((p) => [p.id, p]));
  const queueContacts = new Map<string, QueueContact>(
    people.map((p) => [
      p.id,
      { id: p.id, hasPhone: (p.phone ?? "").trim() !== "", tags: p.tags ?? [] },
    ]),
  );
  return patientQueue(visits as QueueVisit[], queueContacts, now).map((slot) => ({
    ...slot,
    candidates: slot.candidates.map((c) => {
      const p = person.get(c.contactId);
      return {
        ...c,
        patient: p ? `${p.firstName} ${p.lastName}`.trim() || p.prmId : "—",
        prmId: p?.prmId ?? "",
        phone: p?.phone ?? "",
      };
    }),
  }));
}
