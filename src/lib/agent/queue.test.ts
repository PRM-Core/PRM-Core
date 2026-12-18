/**
 * The patient queue, pure: which cancelled visits are freed slots, and who
 * is offered each one, in which order.
 */
import { describe, expect, test } from "bun:test";
import {
  QUEUE_CANDIDATES,
  candidatesFor,
  freedSlotsOf,
  patientQueue,
  type QueueContact,
  type QueueVisit,
} from "./queue";

const NOW = Date.parse("2026-12-18T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

let n = 0;
function visit(contactId: string, daysFromNow: number, over: Partial<QueueVisit> = {}): QueueVisit {
  return {
    id: `v${++n}`,
    contactId,
    title: "Konsultacja kardiologiczna",
    doctor: "dr Jan Demowski",
    specialization: "Kardiologia",
    location: "Filia Centrum",
    startsAt: NOW + daysFromNow * DAY,
    priceGrosze: 25_000,
    systemStatus: daysFromNow < 0 ? "completed" : "booked",
    ...over,
  };
}
const people = (ids: string[], over: Record<string, Partial<QueueContact>> = {}) =>
  new Map<string, QueueContact>(
    ids.map((id) => [id, { id, hasPhone: true, tags: [], ...over[id] }]),
  );
const cancelled = (contactId: string, daysFromNow: number, over: Partial<QueueVisit> = {}) =>
  visit(contactId, daysFromNow, { systemStatus: "cancelled", ...over });

describe("freed slots", () => {
  test("a cancelled upcoming visit within two weeks is a freed slot, soonest first", () => {
    const visits = [
      cancelled("a", 5),
      cancelled("b", 2),
      cancelled("c", -1), // already past
      cancelled("d", 20), // beyond the horizon
      visit("e", 3), // not cancelled
    ];
    expect(freedSlotsOf(visits, NOW).map((v) => v.contactId)).toEqual(["b", "a"]);
  });

  test("a slot the doctor has given to somebody else is not free", () => {
    const visits = [cancelled("a", 2), visit("b", 2)];
    expect(freedSlotsOf(visits, NOW)).toHaveLength(0);
    // Another doctor at the same time does not fill it.
    const other = [cancelled("a", 2), visit("b", 2, { doctor: "lek. Ewa Wzorcowa" })];
    expect(freedSlotsOf(other, NOW)).toHaveLength(1);
  });

  test("two cancellations of the same time are one slot; no doctor, no slot", () => {
    expect(freedSlotsOf([cancelled("a", 2), cancelled("b", 2)], NOW)).toHaveLength(1);
    expect(freedSlotsOf([cancelled("a", 2, { doctor: "" })], NOW)).toHaveLength(0);
  });
});

describe("candidates", () => {
  const slot = cancelled("gone", 2);

  test("the order is: waiting list, same doctor, same specialty, overdue, no follow-up", () => {
    const visits = [
      slot,
      // waiting list, with a later visit in the specialty
      visit("wait", 30, { doctor: "dr Marek Testowy" }),
      // a later visit with the same doctor
      visit("doctor", 10),
      // a later visit in the specialty, another doctor
      visit("specialty", 12, { doctor: "dr Marek Testowy" }),
      // saw this doctor over a year ago (and before that), nothing booked
      visit("overdue", -400),
      visit("overdue", -500),
      // one visit two months ago, no next one
      visit("once", -60),
      // another specialty altogether
      visit("other", 9, { doctor: "lek. Ewa Wzorcowa", specialization: "Dermatologia" }),
    ];
    const ids = ["wait", "doctor", "specialty", "overdue", "once", "other", "gone"];
    const got = candidatesFor(
      slot,
      visits,
      people(ids, { wait: { tags: ["Lista-Rezerwowa"] } }),
      NOW,
    );
    expect(got.map((c) => [c.contactId, c.kind])).toEqual([
      ["wait", "waitlist"],
      ["doctor", "same_doctor"],
      ["specialty", "same_specialty"],
      ["overdue", "overdue"],
      ["once", "no_follow_up"],
    ]);
    expect(got[1].daysEarlier).toBe(8);
    expect(got[3].lastVisitAt).toBe(NOW - 400 * DAY);
  });

  test("within a tier, the one who gains more days comes first", () => {
    const visits = [slot, visit("near", 4), visit("far", 40)];
    const got = candidatesFor(slot, visits, people(["near", "far", "gone"]), NOW);
    expect(got.map((c) => c.contactId)).toEqual(["far", "near"]);
  });

  test("nobody without a phone, with a clash, or who cancelled this very slot", () => {
    const visits = [
      slot,
      visit("nophone", 10),
      visit("clash", 10),
      // …and something else two hours after the slot
      visit("clash", 2, {
        startsAt: (slot.startsAt as number) + 2 * HOUR,
        doctor: "lek. Ewa Wzorcowa",
        specialization: "Dermatologia",
      }),
      visit("gone", 10),
      visit("ok", 10),
    ];
    const got = candidatesFor(
      slot,
      visits,
      people(["nophone", "clash", "gone", "ok"], { nophone: { hasPhone: false } }),
      NOW,
    );
    expect(got.map((c) => c.contactId)).toEqual(["ok"]);
  });

  test("a visit less than a day later is not worth moving", () => {
    const visits = [slot, visit("soon", 2, { startsAt: (slot.startsAt as number) + 5 * HOUR })];
    expect(candidatesFor(slot, visits, people(["soon", "gone"]), NOW)).toHaveLength(0);
  });

  test("one visit long ago is overdue; a visit already booked in the specialty is not", () => {
    const visits = [
      slot,
      visit("once", -60), // a single visit, nothing booked: a follow-up never made
      visit("regular", -60),
      visit("regular", -200),
      visit("booked", -400),
      visit("booked", 2, { startsAt: (slot.startsAt as number) + 6 * HOUR }),
    ];
    const got = candidatesFor(slot, visits, people(["once", "regular", "booked", "gone"]), NOW);
    expect(got.map((c) => [c.contactId, c.kind])).toEqual([["once", "no_follow_up"]]);
  });

  test("the waiting list is about the visit booked here, or a return with nothing booked", () => {
    const visits = [
      slot,
      // waitlisted, later visit in another specialty, seen here long ago: not for this slot's list
      visit("elsewhere", 20, { doctor: "lek. Ewa Wzorcowa", specialization: "Dermatologia" }),
      visit("elsewhere", -100),
      visit("elsewhere", -200),
      // waitlisted, nothing booked anywhere, seen here before
      visit("returning", -100),
      visit("returning", -200),
    ];
    const tags = { tags: ["waitlist"] };
    const got = candidatesFor(
      slot,
      visits,
      people(["elsewhere", "returning", "gone"], { elsewhere: tags, returning: tags }),
      NOW,
    );
    expect(got.map((c) => [c.contactId, c.kind])).toEqual([["returning", "waitlist"]]);
  });

  test("the usual location breaks a tie", () => {
    const visits = [slot, visit("away", 10, { location: "Filia Północ" }), visit("here", 10)];
    const got = candidatesFor(slot, visits, people(["away", "here", "gone"]), NOW);
    expect(got.map((c) => [c.contactId, c.sameLocation])).toEqual([
      ["here", true],
      ["away", false],
    ]);
  });
});

describe("the queue", () => {
  test("each slot carries its top candidates and how many there were", () => {
    const visits = [
      cancelled("gone", 0.5),
      ...Array.from({ length: 8 }, (_, i) => visit(`p${i}`, 5 + i)),
    ];
    const ids = ["gone", ...Array.from({ length: 8 }, (_, i) => `p${i}`)];
    const [slot] = patientQueue(visits, people(ids), NOW);
    expect(slot.shortNotice).toBe(true);
    expect(slot.candidates).toHaveLength(QUEUE_CANDIDATES);
    expect(slot.candidateCount).toBe(8);
    expect(slot.priceGrosze).toBe(25_000);
    expect(slot.candidates[0].contactId).toBe("p7");
  });
});
