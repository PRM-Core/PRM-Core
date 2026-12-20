/**
 * The earlier-slot queue's rules, without a database: the windows, the time
 * to answer, the hours, who is a candidate and in what order, how an SMS
 * answer is read, the settings and the report.
 */
import { describe, expect, test } from "bun:test";
import {
  exclusionOf,
  rankCandidates,
  sameDoctor,
  type CandidateVisit,
  type FreedSlot,
  type PatientFacts,
} from "./candidates";
import { parseConsentReply, parseOfferReply } from "./replies";
import { queueReport, type ReportRelease } from "./report";
import { DEFAULT_SLOT_QUEUE_SETTINGS, normalizeSlotQueueSettings } from "./settings";
import {
  offerExpiresAt,
  offerExpiryMinutes,
  startOfWarsawDay,
  windowFor,
  withinHours,
} from "./windows";

const S = DEFAULT_SLOT_QUEUE_SETTINGS;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Wednesday 16 December 2026, 10:00 in Warsaw (UTC+1). */
const NOW = Date.parse("2026-12-16T09:00:00Z");

describe("windows", () => {
  test("24 h or more ahead is window A", () => {
    expect(windowFor(NOW + 3 * DAY, NOW, S)).toBe("A");
    expect(windowFor(NOW + 24 * HOUR, NOW, S)).toBe("A");
  });

  test("today above the threshold is window B, below it is C", () => {
    expect(windowFor(NOW + 5 * HOUR, NOW, S)).toBe("B");
    expect(windowFor(NOW + 3 * HOUR, NOW, S)).toBe("B");
    expect(windowFor(NOW + 3 * HOUR - 1, NOW, S)).toBe("C");
    expect(windowFor(NOW + 2 * HOUR, NOW, S)).toBe("C");
  });

  test("a slot tomorrow under 24 h away is still an SMS, not a call", () => {
    // 20:00 in Warsaw; the slot is tomorrow at 09:00 — 13 hours away.
    const evening = Date.parse("2026-12-16T19:00:00Z");
    const tomorrowMorning = Date.parse("2026-12-17T08:00:00Z");
    expect(windowFor(tomorrowMorning, evening, S)).toBe("A");
    expect(offerExpiryMinutes(tomorrowMorning, evening, S)).toBe(30);
  });

  test("a service can have its own threshold", () => {
    const tele = normalizeSlotQueueSettings({
      lostThresholdByService: [{ match: "teleporada", minutes: 30 }],
    });
    expect(windowFor(NOW + HOUR, NOW, tele, "Teleporada internistyczna")).toBe("B");
    expect(windowFor(NOW + HOUR, NOW, tele, "Konsultacja")).toBe("C");
  });

  test("time to answer: 2 h far ahead, 45 min a day ahead", () => {
    expect(offerExpiryMinutes(NOW + 3 * DAY, NOW, S)).toBe(120);
    expect(offerExpiryMinutes(NOW + 30 * HOUR, NOW, S)).toBe(45);
  });

  test("an offer never outlives the slot's own deadline", () => {
    const slot = NOW + 3 * HOUR + 10 * MIN;
    expect(offerExpiresAt(slot, NOW, S)).toBe(NOW + 10 * MIN);
  });

  test("hours are Poland's wall clock, the end exclusive", () => {
    const at = (iso: string) => Date.parse(iso);
    expect(withinHours(at("2026-12-16T07:00:00Z"), S.smsSendHours)).toBe(true); // 08:00
    expect(withinHours(at("2026-12-16T06:59:00Z"), S.smsSendHours)).toBe(false); // 07:59
    expect(withinHours(at("2026-12-16T19:00:00Z"), S.smsSendHours)).toBe(false); // 20:00
    // Summer: UTC+2.
    expect(withinHours(at("2026-07-01T06:00:00Z"), S.smsSendHours)).toBe(true); // 08:00
  });

  test("start of the day in Warsaw", () => {
    expect(startOfWarsawDay(NOW)).toBe(Date.parse("2026-12-15T23:00:00Z"));
    expect(startOfWarsawDay(Date.parse("2026-07-01T10:00:00Z"))).toBe(
      Date.parse("2026-06-30T22:00:00Z"),
    );
  });
});

describe("answers", () => {
  test("a clear yes", () => {
    for (const text of ["TAK", "tak", "Tak, biorę", "ok", "Tak, dziękuję!", "YES", "Biorę"]) {
      expect(parseOfferReply(text)).toBe("accept");
    }
  });

  test("a clear no", () => {
    for (const text of ["NIE", "nie, dziękuję", "Nie mogę wtedy", "no", "Rezygnuję"]) {
      expect(parseOfferReply(text)).toBe("decline");
    }
  });

  test("a yes with a condition is not a yes", () => {
    expect(parseOfferReply("Tak, ale wolałabym po 12")).toBe("unclear");
    expect(parseOfferReply("chyba tak")).toBe("unclear");
    expect(parseOfferReply("tak nie wiem")).toBe("unclear");
  });

  test('a filler is not an answer: Polish "no" and "nie wiem" close nothing', () => {
    expect(parseOfferReply("no nie wiem sama")).toBe("unclear");
    expect(parseOfferReply("nie wiem")).toBe("unclear");
    expect(parseOfferReply("no dobrze")).toBe("accept");
    expect(parseOfferReply("No")).toBe("decline");
    expect(parseOfferReply("no thanks")).toBe("decline");
    expect(parseOfferReply("nie jestem pewna")).toBe("unclear");
  });

  test("a question stays a question", () => {
    expect(parseOfferReply("A czy to ten sam gabinet?")).toBe("question");
    expect(parseOfferReply("tak?")).toBe("question");
  });

  test("withdrawing the consent", () => {
    expect(parseOfferReply("STOP OFERTY")).toBe("withdraw");
    expect(parseOfferReply("stop oferty proszę")).toBe("withdraw");
    expect(parseOfferReply("STOP OFFERS")).toBe("withdraw");
  });

  test("anything else is asked again", () => {
    expect(parseOfferReply("jestem w pracy")).toBe("unclear");
    expect(parseOfferReply("")).toBe("unclear");
  });

  test("the consent question takes yes or no", () => {
    expect(parseConsentReply("Tak")).toBe("yes");
    expect(parseConsentReply("nie")).toBe("no");
    expect(parseConsentReply("a po co?")).toBe("other");
  });
});

const slot: FreedSlot = {
  contactId: "canceller",
  doctor: "dr Jan Kowalski",
  service: "Ortopeda",
  location: "",
  startsAt: NOW + 3 * DAY,
  durationMin: null,
};
const visit = (id: string, over: Partial<CandidateVisit> = {}): CandidateVisit => ({
  visitId: id,
  contactId: id,
  doctor: "lek. Jan Kowalski",
  service: "Ortopeda",
  title: "Konsultacja ortopedyczna",
  location: "",
  startsAt: NOW + 20 * DAY,
  durationMin: null,
  priceGrosze: 20000,
  earlierSlotOptIn: true,
  sameDayCallOptIn: false,
  optInAt: NOW - 5 * DAY,
  lastOfferAt: null,
  ...over,
});
const facts = (over: Partial<PatientFacts> = {}): PatientFacts => ({
  reachable: true,
  age: 40,
  attendedVisits: 2,
  offersTotal: 0,
  offersAnswered: 0,
  hungUpOnBot: false,
  otherVisits: [],
  ...over,
});
const factsFor = (visits: CandidateVisit[], over: Record<string, Partial<PatientFacts>> = {}) =>
  new Map(visits.map((v) => [v.contactId, facts(over[v.contactId])]));

describe("candidates", () => {
  test("titles do not make two doctors out of one", () => {
    expect(sameDoctor("dr Jan Kowalski", "lek. Jan Kowalski")).toBe(true);
    expect(sameDoctor("dr n. med. Jan Kowalski", "Jan Kowalski")).toBe(true);
    expect(sameDoctor("dr Jan Kowalski", "dr Anna Kowalska")).toBe(false);
    expect(sameDoctor("", "")).toBe(false);
  });

  test("no consent, no offer", () => {
    const v = visit("a", { earlierSlotOptIn: false });
    expect(exclusionOf(slot, v, facts(), S, NOW)).toBe("no_consent");
    expect(rankCandidates(slot, [v], factsFor([v]), S, NOW)).toEqual([]);
  });

  test("the reasons a visit is left out", () => {
    const f = facts();
    expect(exclusionOf(slot, visit("a", { contactId: "canceller" }), f, S, NOW)).toBe("own_slot");
    expect(exclusionOf(slot, visit("a", { startsAt: NOW + DAY }), f, S, NOW)).toBe("not_later");
    expect(exclusionOf(slot, visit("a", { doctor: "dr Ewa Nowak" }), f, S, NOW)).toBe(
      "other_doctor",
    );
    expect(exclusionOf(slot, visit("a", { lastOfferAt: NOW - HOUR }), f, S, NOW)).toBe(
      "offered_today",
    );
    expect(exclusionOf(slot, visit("a", { lastOfferAt: NOW - DAY }), f, S, NOW)).toBeNull();
    expect(exclusionOf(slot, visit("a"), facts({ reachable: false }), S, NOW)).toBe("unreachable");
    expect(exclusionOf(slot, visit("a"), f, S, NOW, { alreadyOffered: new Set(["a"]) })).toBe(
      "already_offered",
    );
    expect(exclusionOf(slot, visit("a"), f, S, NOW, { sameDayOnly: true })).toBe(
      "no_same_day_consent",
    );
  });

  test("matching by service lets another doctor's patient in", () => {
    const byService = normalizeSlotQueueSettings({ matchBy: "service" });
    const v = visit("a", { doctor: "dr Ewa Nowak" });
    expect(exclusionOf(slot, v, facts(), byService, NOW)).toBeNull();
    expect(exclusionOf(slot, visit("b", { service: "Kardiolog" }), facts(), byService, NOW)).toBe(
      "other_service",
    );
  });

  test("a longer visit does not fit a shorter slot; another site does not match", () => {
    const short = { ...slot, durationMin: 20, location: "Centrum" };
    expect(exclusionOf(short, visit("a", { durationMin: 40 }), facts(), S, NOW)).toBe("too_long");
    expect(exclusionOf(short, visit("a", { durationMin: 20 }), facts(), S, NOW)).toBeNull();
    expect(exclusionOf(short, visit("a", { location: "Mokotów" }), facts(), S, NOW)).toBe(
      "other_location",
    );
  });

  test("a patient busy at that hour is not asked", () => {
    const busy = facts({
      otherVisits: [{ visitId: "x", startsAt: slot.startsAt + 10 * MIN, durationMin: 30 }],
    });
    expect(exclusionOf(slot, visit("a"), busy, S, NOW)).toBe("collision");
  });

  test("the bigger gain goes first, then the one who answers", () => {
    const far = visit("far", { startsAt: NOW + 40 * DAY });
    const near = visit("near", { startsAt: NOW + 6 * DAY });
    const ranked = rankCandidates(slot, [near, far], factsFor([near, far]), S, NOW);
    expect(ranked.map((c) => c.visit.visitId)).toEqual(["far", "near"]);
    expect(ranked[0].daysEarlier).toBe(37);

    const a = visit("a");
    const b = visit("b");
    const byAnswers = rankCandidates(
      slot,
      [a, b],
      factsFor([a, b], {
        a: { offersTotal: 4, offersAnswered: 0 },
        b: { offersTotal: 4, offersAnswered: 4 },
      }),
      S,
      NOW,
    );
    expect(byAnswers.map((c) => c.visit.visitId)).toEqual(["b", "a"]);
  });

  test("one patient is asked about one visit", () => {
    const first = visit("v1", { contactId: "p", startsAt: NOW + 10 * DAY });
    const second = visit("v2", { contactId: "p", startsAt: NOW + 30 * DAY });
    const ranked = rankCandidates(slot, [first, second], new Map([["p", facts()]]), S, NOW);
    expect(ranked.map((c) => c.visit.visitId)).toEqual(["v2"]);
  });

  test("who the reception calls instead of the machine", () => {
    const priced = normalizeSlotQueueSettings({ expensiveFromGrosze: 50000 });
    const vs = [
      visit("senior"),
      visit("first"),
      visit("dear", { priceGrosze: 90000 }),
      visit("ok"),
    ];
    const ranked = rankCandidates(
      slot,
      vs,
      factsFor(vs, {
        senior: { age: 70 },
        first: { attendedVisits: 0 },
      }),
      priced,
      NOW,
    );
    const reasons = Object.fromEntries(ranked.map((c) => [c.visit.visitId, c.staffReasons]));
    expect(reasons.senior).toEqual(["age65"]);
    expect(reasons.first).toEqual(["first_visit"]);
    expect(reasons.dear).toEqual(["priority_service"]);
    expect(reasons.ok).toEqual([]);
  });
});

describe("settings", () => {
  test("defaults follow the starting proposal", () => {
    expect(S.enabled).toBe(false);
    expect(S.lostThresholdMinutes).toBe(180);
    expect(S.waveSize).toBe(5);
    expect(S.offerExpiryMinutes).toEqual({ far: 120, near: 45, tomorrow: 30 });
    expect(S.maxOffersWithoutResponse).toBe(10);
    expect(S.smsSendHours).toEqual({ from: "08:00", to: "20:00" });
    expect(S.matchBy).toBe("provider");
  });

  test("a stored value is not trusted", () => {
    const s = normalizeSlotQueueSettings({
      waveSize: 500,
      lostThresholdMinutes: "abc",
      smsSendHours: { from: "22:00", to: "06:00" },
      matchBy: "anything",
      unknown: true,
    });
    expect(s.waveSize).toBe(20);
    expect(s.lostThresholdMinutes).toBe(180);
    expect(s.smsSendHours).toEqual({ from: "08:00", to: "20:00" });
    expect(s.matchBy).toBe("provider");
    expect("unknown" in s).toBe(false);
  });
});

describe("report", () => {
  const release = (over: Partial<ReportRelease>): ReportRelease => ({
    doctor: "dr Jan Kowalski",
    service: "Ortopeda",
    releasedAt: NOW,
    releaseWindow: "A",
    status: "open",
    filledVia: "",
    filledAt: null,
    daysEarlier: null,
    lostReason: "",
    valueGrosze: 20000,
    ...over,
  });

  test("fill rate, medians, values and channels", () => {
    const releases = [
      release({ status: "filled", filledVia: "sms", filledAt: NOW + 30 * MIN, daysEarlier: 10 }),
      release({ status: "filled", filledVia: "sms", filledAt: NOW + 90 * MIN, daysEarlier: 20 }),
      release({ status: "filled", filledVia: "outside", filledAt: NOW + HOUR }),
      release({ status: "lost", lostReason: "late_cancel", releaseWindow: "C" }),
      release({
        status: "lost",
        lostReason: "no_acceptance",
        releaseWindow: "B",
        doctor: "dr Ewa Nowak",
      }),
      release({ status: "open" }),
    ];
    const report = queueReport(releases, [
      { channel: "sms", status: "accepted" },
      { channel: "sms", status: "accepted" },
      { channel: "sms", status: "expired" },
      { channel: "sms", status: "declined" },
      { channel: "sms", status: "sent" },
      { channel: "staff_call", status: "no_answer" },
      { channel: "staff_call", status: "sent" },
    ]);
    const tot = report.totals;
    expect(tot.released).toBe(6);
    expect(tot.filled).toBe(3);
    expect(tot.filledByQueue).toBe(2);
    expect(tot.filledOutside).toBe(1);
    expect(tot.lost).toBe(2);
    expect(tot.lostByReason).toEqual({ late_cancel: 1, no_candidates: 0, no_acceptance: 1 });
    expect(tot.inProgress).toBe(1);
    expect(tot.fillRate).toBeCloseTo(2 / 5);
    expect(tot.fillRateA).toBeCloseTo(2 / 3);
    expect(tot.fillRateB).toBe(0);
    expect(tot.medianMinutesToFill).toBe(60);
    expect(tot.medianDaysEarlier).toBe(15);
    expect(tot.valueRecoveredGrosze).toBe(40000);
    expect(tot.valueLostGrosze).toBe(40000);
    expect(report.channels.sms).toEqual({ offers: 5, accepted: 2, conversion: 0.5 });
    expect(report.channels.voicebot.conversion).toBeNull();
    expect(report.staffCallsMade).toBe(1);
    expect(report.byDoctor.map((d) => d.name)).toEqual(["dr Jan Kowalski", "dr Ewa Nowak"]);
    expect(report.byDay).toEqual([{ day: "2026-12-16", released: 6, filled: 3, lost: 2 }]);
  });
});
