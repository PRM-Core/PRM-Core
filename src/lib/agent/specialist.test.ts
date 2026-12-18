/**
 * Which specialist a medical question goes to — from the patient's own
 * visits and from a doctor named in the message.
 */
import { describe, expect, test } from "bun:test";
import {
  isSameDoctor,
  nameParts,
  namesDoctor,
  pickSpecialist,
  type SpecialistVisit,
} from "./specialist";

const NOW = Date.parse("2026-12-18T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

const visit = (
  doctor: string,
  daysFromNow: number,
  over: Partial<SpecialistVisit> = {},
): SpecialistVisit => ({
  doctor,
  title: "Konsultacja",
  startsAt: NOW + daysFromNow * DAY,
  systemStatus: daysFromNow < 0 ? "completed" : "booked",
  ...over,
});

describe("names", () => {
  test("titles are not part of a name", () => {
    expect(nameParts("lek. Anna Przykładowska")).toEqual(["anna", "przykladowska"]);
    expect(nameParts("Dr Jan Demowski")).toEqual(["jan", "demowski"]);
    expect(nameParts("prof. dr hab. n. med. Ewa Wzorcowa")).toEqual(["ewa", "wzorcowa"]);
  });

  test("a doctor is named by surname, in any case of the declension", () => {
    expect(namesDoctor("Mam pytanie do doktora Demowskiego", "dr Jan Demowski")).toBe(true);
    expect(namesDoctor("Byłam u pani Przykładowskiej", "lek. Anna Przykładowska")).toBe(true);
    expect(namesDoctor("question for Dr Demowski please", "Dr Jan Demowski")).toBe(true);
    expect(namesDoctor("Mam pytanie o wyniki", "dr Jan Demowski")).toBe(false);
  });

  test("a short surname never matches by accident", () => {
    expect(namesDoctor("Nowa recepta, proszę", "dr Adam Nowa")).toBe(false);
  });

  test("a user account is the doctor when first and last name agree", () => {
    expect(isSameDoctor("lek. Anna Przykładowska", "Anna", "Przykładowska")).toBe(true);
    expect(isSameDoctor("dr Jan Demowski", "Jan", "DEMOWSKI")).toBe(true);
    expect(isSameDoctor("dr Jan Demowski", "Janina", "Demowska")).toBe(false);
    expect(isSameDoctor("", "", "")).toBe(false);
  });
});

describe("the choice", () => {
  test("a doctor named in the message wins over the latest visit", () => {
    const visits = [visit("dr Jan Demowski", -200), visit("lek. Ewa Wzorcowa", -5)];
    const got = pickSpecialist("Pytanie do dr. Demowskiego o lek", visits, NOW)!;
    expect([got.doctor, got.basis]).toEqual(["dr Jan Demowski", "named"]);
  });

  test("a doctor the patient never saw is not picked, whatever the message says", () => {
    const visits = [visit("lek. Ewa Wzorcowa", -5)];
    const got = pickSpecialist("Pytanie do dr. Demowskiego", visits, NOW)!;
    expect([got.doctor, got.basis]).toEqual(["lek. Ewa Wzorcowa", "recent_visit"]);
  });

  test("a visit in the last 90 days: its doctor", () => {
    const visits = [visit("dr Jan Demowski", -30), visit("lek. Ewa Wzorcowa", 3)];
    const got = pickSpecialist("Kiedy zdjąć opatrunek?", visits, NOW)!;
    expect([got.doctor, got.basis, got.visitAt]).toEqual([
      "dr Jan Demowski",
      "recent_visit",
      NOW - 30 * DAY,
    ]);
  });

  test("no recent visit: the doctor of the next one, then of the last one", () => {
    const next = pickSpecialist(
      "Pytanie",
      [visit("dr Jan Demowski", -200), visit("lek. Ewa Wzorcowa", 3)],
      NOW,
    )!;
    expect([next.doctor, next.basis]).toEqual(["lek. Ewa Wzorcowa", "next_visit"]);
    const last = pickSpecialist("Pytanie", [visit("dr Jan Demowski", -200)], NOW)!;
    expect([last.doctor, last.basis]).toEqual(["dr Jan Demowski", "last_visit"]);
  });

  test("missed, cancelled and doctorless visits do not count", () => {
    const visits = [
      visit("dr Jan Demowski", -10, { systemStatus: "booked" }), // a no-show
      visit("lek. Ewa Wzorcowa", 4, { systemStatus: "cancelled" }),
      visit("", -3),
    ];
    expect(pickSpecialist("Pytanie", visits, NOW)).toBeNull();
  });

  test("no visits, nobody named", () => {
    expect(pickSpecialist("Pytanie do dr. Demowskiego", [], NOW)).toBeNull();
  });
});
