/**
 * The earlier-slot queue against the acceptance criteria of its specification
 * (the numbers in the test names are the criteria's). Own temp database, demo
 * transports — every SMS lands in the demo outbox, nothing leaves the machine.
 * The voice machine is a stand-in registered from code.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { VoiceCall } from "./voice";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prm-slot-queue-"));
const dbUrl = `file:${path.join(dir, "test.db")}`;
process.env.DATABASE_URL = dbUrl;
const savedDemo = process.env.PRM_DEMO;
process.env.PRM_DEMO = "1";

const {
  acceptOffer,
  addStaffRelease,
  confirmMove,
  failMove,
  handleQueueSms,
  lateCancellations,
  pauseRelease,
  recordCallOutcome,
  reportVoiceOutcome,
  runSlotQueue,
  saveSlotQueueSettings,
  sendManualOffer,
  setVisitConsent,
  takeReleaseManually,
} = await import("./engine.server");
const { loadQueueReport, loadSlotPanel } = await import("./panel.server");
const { registerVoiceCaller, unregisterVoiceCaller } = await import("./voice");
const { recordInboundMessage } = await import("../inbox/inbox.server");
const { getDb } = await import("../db/client.server");
const {
  appSettings,
  contacts,
  contactVisits,
  engineEvents,
  inboxMessages,
  inboxThreads,
  slotOffers,
  slotReleases,
  smsSenders,
} = await import("../db/schema");
const { demoOutbox, listDemoOutbox } = await import("../demo/outbox.server");
const { eq } = await import("drizzle-orm");

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Wednesday 16 December 2026, 10:00 in Warsaw. */
const NOW = Date.parse("2026-12-16T09:00:00Z");
const DOCTOR = "dr Jan Próbny";

/** A valid PESEL for somebody born on the given day (20th century). */
function pesel(yy: number, mm: number, dd: number, serial = "1234"): string {
  const base = `${String(yy).padStart(2, "0")}${String(mm).padStart(2, "0")}${String(dd).padStart(2, "0")}${serial}`;
  const weights = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  const sum = weights.reduce((acc, w, i) => acc + w * Number(base[i]), 0);
  return base + String((10 - (sum % 10)) % 10);
}

let phoneSeq = 0;
async function person(id: string, over: { pesel?: string; phone?: string } = {}) {
  phoneSeq++;
  await getDb()
    .insert(contacts)
    .values({
      id,
      prmId: `PRM-${id}`,
      firstName: "Anna",
      lastName: `Testowa-${id}`,
      email: `${id}@example.invalid`,
      phone: over.phone ?? `+48000${String(100000 + phoneSeq)}`,
      pesel: over.pesel ?? "",
      segments: [],
      tags: [],
      source: "test",
      medium: "",
      campaign: "",
      createdAt: "2025-01-01",
      status: "patient",
      customFields: {},
    });
}

interface VisitOver {
  status?: string;
  doctor?: string;
  optIn?: boolean;
  sameDay?: boolean;
  optInSource?: "online" | "phone" | "sms_followup" | "staff" | "";
  price?: number | null;
  createdAt?: number;
}
async function visit(id: string, contactId: string, startsAt: number, over: VisitOver = {}) {
  await getDb()
    .insert(contactVisits)
    .values({
      id,
      contactId,
      externalId: id,
      title: "Konsultacja ortopedyczna",
      doctor: over.doctor ?? DOCTOR,
      specialization: "Ortopeda",
      location: "",
      startsAt,
      source: "testsys",
      systemStatus: over.status ?? "booked",
      createdAt: over.createdAt ?? NOW - 10 * DAY,
      priceGrosze: over.price === undefined ? 20000 : over.price,
      systemVisitId: null,
      stateEventSent: "",
      earlierSlotOptIn: over.optIn ? 1 : 0,
      sameDayCallOptIn: over.sameDay ? 1 : 0,
      optInSource: over.optInSource ?? (over.optIn ? "online" : ""),
      optInAt: over.optIn ? NOW - 5 * DAY : null,
      consentDialog: over.optIn ? "done" : "",
    });
}

/** A patient with a later visit, with the consent unless told otherwise. */
async function candidate(id: string, startsAt: number, over: VisitOver & { pesel?: string } = {}) {
  await person(id, { pesel: over.pesel });
  await visit(`v-${id}`, id, startsAt, { optIn: true, ...over });
}

/** A visit that took place — so the awaited one is not the patient's first. */
const attended = (id: string) => visit(`past-${id}`, id, NOW - 60 * DAY, { status: "completed" });

async function cancel(visitId: string) {
  await getDb()
    .update(contactVisits)
    .set({ systemStatus: "cancelled" })
    .where(eq(contactVisits.id, visitId));
}

const db = () => getDb();
const offersOf = async (releaseId?: string) => {
  const all = await db().select().from(slotOffers);
  return releaseId ? all.filter((o) => o.releaseId === releaseId) : all;
};
const releaseOf = async (visitId: string) =>
  (await db().select().from(slotReleases).where(eq(slotReleases.visitId, visitId)).get())!;
const visitRow = async (id: string) =>
  (await db().select().from(contactVisits).where(eq(contactVisits.id, id)).get())!;
const sms = async () => (await db().select().from(demoOutbox)).filter((m) => m.channel === "sms");
const smsTo = async (contactId: string) => {
  const c = (await db().select().from(contacts).where(eq(contacts.id, contactId)).get())!;
  return (await sms()).filter((m) => m.to === c.phone).map((m) => m.body);
};

let calls: VoiceCall[] = [];
const fakeCaller = {
  id: "test-voice",
  name: "Test voice",
  available: () => true,
  call: async (call: VoiceCall) => {
    calls.push(call);
  },
};

beforeAll(async () => {
  const r = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: dbUrl, MIGRATIONS_DIR: "./src/lib/db/migrations" },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  // Creates the demo outbox table.
  await listDemoOutbox(1);
});

beforeEach(async () => {
  for (const table of [
    slotOffers,
    slotReleases,
    contactVisits,
    contacts,
    demoOutbox,
    engineEvents,
    inboxMessages,
    inboxThreads,
    appSettings,
    smsSenders,
  ]) {
    await db().delete(table);
  }
  await db().insert(smsSenders).values({
    id: "s1",
    label: "Recepcja",
    value: "+48000000001",
    kind: "number",
    isDefault: 1,
    createdAt: NOW,
  });
  calls = [];
  unregisterVoiceCaller("test-voice");
  phoneSeq = 0;
  await saveSlotQueueSettings({ enabled: true }, NOW - 30 * DAY);
  // The pass that takes stock of what was cancelled before the queue was on.
  await runSlotQueue(NOW - 30 * DAY + MIN);
});

afterAll(() => {
  if (savedDemo === undefined) delete process.env.PRM_DEMO;
  else process.env.PRM_DEMO = savedDemo;
  fs.rmSync(dir, { recursive: true, force: true });
});

/** The slot a patient gives up, `ahead` from now. */
async function freedSlot(ahead: number, id = "gone") {
  await person(`p-${id}`);
  await visit(id, `p-${id}`, NOW + ahead);
  await cancel(id);
  return id;
}

describe("the earlier-slot queue", () => {
  test("1. a visit without the consent never gets an offer", async () => {
    await freedSlot(3 * DAY);
    await candidate("with", NOW + 20 * DAY);
    await candidate("without", NOW + 25 * DAY, { optIn: false });

    await runSlotQueue(NOW);
    await runSlotQueue(NOW + 3 * HOUR);
    await runSlotQueue(NOW + DAY);
    const offered = (await offersOf()).map((o) => o.contactId);
    expect(new Set(offered)).toEqual(new Set(["with"]));
    expect(await smsTo("without")).toEqual([]);

    // Not even by hand.
    const release = await releaseOf("gone");
    expect(await sendManualOffer(release.id, "v-without", NOW + DAY)).toBe("no_consent");
    expect(await smsTo("without")).toEqual([]);
  });

  test("2. cancelled three days ahead: SMS to five at most, then the next wave", async () => {
    await freedSlot(3 * DAY);
    for (let i = 1; i <= 7; i++) await candidate(`c${i}`, NOW + (10 + i) * DAY);

    const run = await runSlotQueue(NOW);
    expect(run.released).toBe(1);
    const release = await releaseOf("gone");
    expect(release.status).toBe("open");
    expect(release.releaseWindow).toBe("A");
    let offers = await offersOf(release.id);
    expect(offers.length).toBe(5);
    expect(offers.every((o) => o.channel === "sms" && o.waveNo === 1)).toBe(true);
    // Two hours to answer, three days ahead.
    expect(offers.every((o) => o.expiresAt === NOW + 2 * HOUR)).toBe(true);
    expect((await sms()).length).toBe(5);
    const text = (await sms())[0].body;
    expect(text).toContain("Zwolnił się wcześniejszy termin");
    expect(text).toContain(DOCTOR);
    expect(text).toContain("Odpisz TAK");
    expect(text).toContain("Oferta ważna do 12:00");

    // While the wave is out, nothing more is sent.
    await runSlotQueue(NOW + HOUR);
    expect((await offersOf(release.id)).length).toBe(5);

    // The wave ran out: the other two are asked.
    await runSlotQueue(NOW + 2 * HOUR + MIN);
    offers = await offersOf(release.id);
    expect(offers.length).toBe(7);
    expect(offers.filter((o) => o.waveNo === 1).every((o) => o.status === "expired")).toBe(true);
    expect(offers.filter((o) => o.waveNo === 2).length).toBe(2);
    expect((await sms()).length).toBe(7);
    // The gain decides the order: the latest visits were in the first wave.
    const first = offers.filter((o) => o.waveNo === 1).map((o) => o.contactId);
    expect(new Set(first)).toEqual(new Set(["c3", "c4", "c5", "c6", "c7"]));
  });

  test("3. two answer TAK in the same second: exactly one gets the slot", async () => {
    await freedSlot(3 * DAY);
    await candidate("a", NOW + 20 * DAY);
    await candidate("b", NOW + 21 * DAY);
    await runSlotQueue(NOW);

    const at = NOW + 10 * MIN;
    await Promise.all([handleQueueSms("a", "TAK", at), handleQueueSms("b", "Tak", at)]);

    const release = await releaseOf("gone");
    expect(release.status).toBe("filled");
    const winner = release.filledByContactId!;
    const loser = winner === "a" ? "b" : "a";
    const offers = await offersOf(release.id);
    expect(offers.find((o) => o.contactId === winner)!.status).toBe("accepted");
    expect(offers.find((o) => o.contactId === loser)!.status).toBe("taken_by_other");

    expect(
      (await smsTo(winner)).some((m) => m.startsWith("Potwierdzamy: wizyta przeniesiona")),
    ).toBe(true);
    const lost = await smsTo(loser);
    expect(lost.some((m) => m.startsWith("Termin został już zajęty"))).toBe(true);
    expect(lost.some((m) => m.startsWith("Potwierdzamy"))).toBe(false);

    // One visit in the slot, the loser's visit untouched.
    const inSlot = (await db().select().from(contactVisits)).filter(
      (v) => v.startsAt === NOW + 3 * DAY && v.systemStatus !== "cancelled",
    );
    expect(inSlot.length).toBe(1);
    expect(inSlot[0].contactId).toBe(winner);
    expect((await visitRow(`v-${loser}`)).systemStatus).toBe("booked");
  });

  test("4. the slot the accepting patient left is freed and offered on", async () => {
    await freedSlot(3 * DAY);
    await candidate("mover", NOW + 10 * DAY);
    await candidate("later", NOW + 30 * DAY);
    await runSlotQueue(NOW);
    // Both were asked about the first slot; "mover" takes it.
    expect(await handleQueueSms("mover", "TAK", NOW + 5 * MIN)).toBe(true);

    const old = await visitRow("v-mover");
    expect(old.systemStatus).toBe("cancelled");
    // The patient did not cancel: no "your visit was cancelled" event.
    expect(old.stateEventSent).toBe("cancelled");
    const chained = await releaseOf("v-mover");
    expect(chained.releaseReason).toBe("rescheduled_earlier");
    expect(chained.status).toBe("open");
    expect(chained.startsAt).toBe(NOW + 10 * DAY);
    const first = await releaseOf("gone");
    expect(first.daysEarlier).toBe(7);
    const moved = await visitRow(first.filledByVisitId!);
    expect(moved.contactId).toBe("mover");
    expect(moved.startsAt).toBe(NOW + 3 * DAY);
    // The consent was used up by the move.
    expect(moved.earlierSlotOptIn).toBe(0);

    // The process runs for the new release — the next day, since "later" was
    // already asked today.
    await runSlotQueue(NOW + HOUR);
    expect((await offersOf(chained.id)).length).toBe(0);
    await runSlotQueue(NOW + DAY);
    const next = await offersOf(chained.id);
    expect(next.map((o) => o.contactId)).toEqual(["later"]);
  });

  test("5. cancelled for today in five hours: the machine calls one by one, a senior goes to the reception", async () => {
    registerVoiceCaller(fakeCaller);
    await freedSlot(5 * HOUR);
    await candidate("bot1", NOW + 10 * DAY, { sameDay: true, pesel: pesel(86, 5, 10) });
    await attended("bot1");
    await candidate("bot2", NOW + 12 * DAY, { sameDay: true, pesel: pesel(90, 3, 2) });
    await attended("bot2");
    await candidate("senior", NOW + 14 * DAY, { sameDay: true, pesel: pesel(50, 5, 10) });
    await attended("senior");
    await candidate("first", NOW + 16 * DAY, { sameDay: true, pesel: pesel(92, 1, 1) });
    // Agreed to earlier slots, but not to a call on the day.
    await candidate("smsonly", NOW + 18 * DAY, { sameDay: false });
    await attended("smsonly");

    await runSlotQueue(NOW);
    const release = await releaseOf("gone");
    expect(release.releaseWindow).toBe("B");
    let offers = await offersOf(release.id);
    const by = (id: string) => offers.find((o) => o.contactId === id);
    expect(by("smsonly")).toBeUndefined();
    expect(by("senior")!.channel).toBe("staff_call");
    expect(by("senior")!.staffReason).toBe("age65");
    expect(by("first")!.channel).toBe("staff_call");
    expect(by("first")!.staffReason).toBe("first_visit");
    // One call, to the patient who gains the most.
    expect(calls.length).toBe(1);
    expect(by("bot2")!.channel).toBe("voicebot");
    expect(by("bot1")).toBeUndefined();
    expect(calls[0].mustDiscloseAutomation).toBe(true);
    expect(calls[0].mustOfferReception).toBe(true);
    // No SMS offers in this window.
    expect((await sms()).length).toBe(0);

    // The call is still on: nobody else is phoned.
    await runSlotQueue(NOW + MIN);
    expect(calls.length).toBe(1);

    // No answer → the next patient, and no SMS after the missed call.
    await reportVoiceOutcome(calls[0].offerId, "no_answer", NOW + 2 * MIN);
    await runSlotQueue(NOW + 3 * MIN);
    expect(calls.length).toBe(2);
    offers = await offersOf(release.id);
    expect(offers.find((o) => o.contactId === "bot2")!.status).toBe("no_answer");
    expect(offers.find((o) => o.contactId === "bot1")!.channel).toBe("voicebot");
    expect((await sms()).length).toBe(0);

    // The second patient agrees: the visit is moved, the confirmation is an SMS.
    const result = await reportVoiceOutcome(calls[1].offerId, "accepted", NOW + 4 * MIN);
    expect(result.result).toBe("filled");
    expect((await releaseOf("gone")).filledVia).toBe("voicebot");
    expect((await smsTo("bot1")).some((m) => m.startsWith("Potwierdzamy"))).toBe(true);
    // The reception's open calls are closed with the slot.
    offers = await offersOf(release.id);
    expect(offers.find((o) => o.contactId === "senior")!.status).toBe("taken_by_other");
  });

  test("5b. without a voice machine every same-day candidate is the reception's call", async () => {
    await freedSlot(5 * HOUR);
    await candidate("x", NOW + 10 * DAY, { sameDay: true });
    await attended("x");
    await runSlotQueue(NOW);
    const offers = await offersOf();
    expect(offers.map((o) => [o.contactId, o.channel, o.staffReason])).toEqual([
      ["x", "staff_call", "no_voicebot"],
    ]);
    const panel = await loadSlotPanel(NOW);
    expect(panel.voicebot).toBe(false);
    // The number is shown for the call that has to be made.
    expect(panel.releases[0].offers[0].phone).not.toBe("");

    const result = await recordCallOutcome(offers[0].id, "accepted", NOW + 5 * MIN);
    expect(result.result).toBe("filled");
    expect((await releaseOf("gone")).filledVia).toBe("staff_call");
    expect((await smsTo("x")).some((m) => m.startsWith("Potwierdzamy"))).toBe(true);
  });

  test("6. cancelled two hours ahead: no offer, lost, in the report", async () => {
    await freedSlot(2 * HOUR);
    await candidate("c", NOW + 10 * DAY, { sameDay: true });
    await runSlotQueue(NOW);

    const release = await releaseOf("gone");
    expect(release.status).toBe("lost");
    expect(release.lostReason).toBe("late_cancel");
    expect(release.releaseWindow).toBe("C");
    expect((await offersOf()).length).toBe(0);
    expect((await sms()).length).toBe(0);

    const report = await loadQueueReport(30, NOW + MIN);
    expect(report.totals.lost).toBe(1);
    expect(report.totals.lostByReason.late_cancel).toBe(1);
    expect(report.totals.valueLostGrosze).toBe(20000);
    // An input for the no-show risk of the patient who cancelled late.
    expect(await lateCancellations("p-gone")).toBe(1);
  });

  test("7. the slot drops under three hours during the calls: the machine stops, lost", async () => {
    registerVoiceCaller(fakeCaller);
    await freedSlot(4 * HOUR);
    await candidate("bot", NOW + 10 * DAY, { sameDay: true });
    await attended("bot");
    await candidate("senior", NOW + 12 * DAY, { sameDay: true, pesel: pesel(48, 2, 2) });
    await attended("senior");
    await runSlotQueue(NOW);
    expect(calls.length).toBe(1);

    await runSlotQueue(NOW + HOUR + MIN);
    const release = await releaseOf("gone");
    expect(release.status).toBe("lost");
    expect(release.lostReason).toBe("no_acceptance");
    const offers = await offersOf(release.id);
    expect(offers.every((o) => o.status === "expired")).toBe(true);
    // A "yes" that comes after that moves nothing.
    const late = await reportVoiceOutcome(calls[0].offerId, "accepted", NOW + HOUR + 2 * MIN);
    expect(late.result).toBe("expired");
    expect((await visitRow("v-bot")).systemStatus).toBe("booked");
    expect((await releaseOf("gone")).status).toBe("lost");
    await runSlotQueue(NOW + HOUR + 3 * MIN);
    expect(calls.length).toBe(1);
  });

  test("8. one offer a day per visit; after ten without a reaction the consent ends", async () => {
    await candidate("quiet", NOW + 60 * DAY);
    // Two slots freed on the same day: one offer only.
    await freedSlot(3 * DAY, "s1");
    await freedSlot(4 * DAY, "s2");
    await runSlotQueue(NOW);
    expect((await offersOf()).length).toBe(1);
    await runSlotQueue(NOW + 3 * HOUR);
    expect((await offersOf()).length).toBe(1);
    expect((await visitRow("v-quiet")).offersWithoutResponse).toBe(1);

    // Day after day a slot is freed and the patient says nothing.
    for (let day = 1; day <= 9; day++) {
      const at = NOW + day * DAY;
      await person(`p-d${day}`);
      await visit(`d${day}`, `p-d${day}`, at + 5 * DAY);
      await cancel(`d${day}`);
      // Close what is still open from before, so one new offer goes out.
      for (const r of await db().select().from(slotReleases)) {
        if (r.status === "open" && r.visitId !== `d${day}`) await takeReleaseManually(r.id, at);
      }
      await runSlotQueue(at);
      await runSlotQueue(at + 3 * HOUR);
    }
    const quiet = await visitRow("v-quiet");
    expect(quiet.offersWithoutResponse).toBe(10);
    expect(quiet.earlierSlotOptIn).toBe(0);
    const before = (await offersOf()).length;
    expect(before).toBe(10);

    // The eleventh slot: nobody is asked.
    const at = NOW + 10 * DAY;
    await freedSlot(15 * DAY, "s11");
    await runSlotQueue(at);
    expect((await offersOf()).length).toBe(before);
  });

  test("8b. any answer resets the count", async () => {
    await candidate("p", NOW + 60 * DAY);
    await freedSlot(3 * DAY);
    await db()
      .update(contactVisits)
      .set({ offersWithoutResponse: 7 })
      .where(eq(contactVisits.id, "v-p"));
    await runSlotQueue(NOW);
    expect(await handleQueueSms("p", "Nie, dziękuję", NOW + MIN)).toBe(true);
    expect((await visitRow("v-p")).offersWithoutResponse).toBe(0);
    expect((await offersOf())[0].status).toBe("declined");
    expect((await smsTo("p")).some((m) => m.startsWith("Rozumiemy"))).toBe(true);
    // The consent stays: a "no" to one slot is not a "no" to the next.
    expect((await visitRow("v-p")).earlierSlotOptIn).toBe(1);
  });

  test("9. no SMS outside the sending hours, no calls outside the reception's", async () => {
    // 22:00 in Warsaw: a slot in three days is freed.
    const night = Date.parse("2026-12-16T21:00:00Z");
    await person("p-n");
    await visit("n", "p-n", night + 3 * DAY);
    await cancel("n");
    await candidate("c", night + 20 * DAY);
    await runSlotQueue(night);
    expect((await releaseOf("n")).status).toBe("open");
    expect((await sms()).length).toBe(0);
    // 07:59 — still nothing; 08:00 — the first wave.
    await runSlotQueue(Date.parse("2026-12-17T06:59:00Z"));
    expect((await sms()).length).toBe(0);
    await runSlotQueue(Date.parse("2026-12-17T07:00:00Z"));
    expect((await sms()).length).toBe(1);

    // 07:00 in Warsaw, a slot today at 12:00: the reception is not in yet.
    const early = Date.parse("2026-12-18T06:00:00Z");
    await person("p-m");
    await visit("m", "p-m", early + 5 * HOUR);
    await cancel("m");
    await candidate("d", early + 20 * DAY, { sameDay: true });
    await runSlotQueue(early);
    const release = await releaseOf("m");
    expect(release.releaseWindow).toBe("B");
    expect((await offersOf(release.id)).length).toBe(0);
    await runSlotQueue(early + HOUR);
    expect((await offersOf(release.id)).map((o) => o.channel)).toEqual(["staff_call"]);
  });

  test("10. a patient from a foreign channel is asked by SMS; TAK saves the consent", async () => {
    await saveSlotQueueSettings({ askConsentBySms: true }, NOW);
    await person("portal");
    // Booked through a portal: nobody asked, nothing is known.
    await visit("v-portal", "portal", NOW + 14 * DAY, { createdAt: NOW - HOUR });
    // Booked through the clinic's own form, with a "no": never asked again.
    await person("form");
    await visit("v-form", "form", NOW + 14 * DAY, { createdAt: NOW - HOUR, optInSource: "online" });

    const run = await runSlotQueue(NOW);
    expect(run.consentQuestions).toBe(1);
    const asked = await smsTo("portal");
    expect(asked.length).toBe(1);
    expect(asked[0]).toContain("Potwierdzamy wizytę");
    expect(asked[0]).toContain("Czy poinformować Cię, jeśli zwolni się wcześniejszy termin?");
    expect(await smsTo("form")).toEqual([]);
    // Asked once.
    await runSlotQueue(NOW + HOUR);
    expect((await smsTo("portal")).length).toBe(1);

    // The answer comes in as any SMS does — through the inbox.
    await recordInboundMessage({
      contactId: "portal",
      channel: "sms",
      subject: "SMS",
      body: "TAK",
      source: "sms",
      occurredAt: NOW + 2 * HOUR,
    });
    let row = await visitRow("v-portal");
    expect(row.earlierSlotOptIn).toBe(1);
    expect(row.optInSource).toBe("sms_followup");
    expect(row.optInAt).toBe(NOW + 2 * HOUR);
    // The second question follows in the same conversation.
    expect((await smsTo("portal"))[1] ?? (await smsTo("portal"))[0]).toBeDefined();
    expect((await smsTo("portal")).some((m) => m.includes("zadzwonić w dniu wizyty"))).toBe(true);
    // The queue dealt with it: kept in the thread, nothing left to read, and
    // no event for the automations to answer a second time.
    const thread = (await db().select().from(inboxThreads))[0];
    expect(thread.unreadCount).toBe(0);
    expect((await db().select().from(inboxMessages)).some((m) => m.body === "TAK")).toBe(true);
    expect(
      (await db().select().from(engineEvents)).filter((e) => e.type === "contact.message_received")
        .length,
    ).toBe(0);

    expect(await handleQueueSms("portal", "tak", NOW + 3 * HOUR)).toBe(true);
    row = await visitRow("v-portal");
    expect(row.sameDayCallOptIn).toBe(1);
    expect(row.consentDialog).toBe("done");
  });

  test("10b. the consent can be taken back: STOP OFERTY, and at the reception", async () => {
    await candidate("p", NOW + 20 * DAY, { sameDay: true });
    expect(await handleQueueSms("p", "STOP OFERTY", NOW)).toBe(true);
    let row = await visitRow("v-p");
    expect(row.earlierSlotOptIn).toBe(0);
    expect(row.sameDayCallOptIn).toBe(0);
    expect((await smsTo("p")).some((m) => m.startsWith("Nie będziemy już wysyłać ofert"))).toBe(
      true,
    );

    expect(
      await setVisitConsent({
        visitId: "v-p",
        earlier: true,
        sameDay: true,
        source: "phone",
        now: NOW,
      }),
    ).toBe(true);
    row = await visitRow("v-p");
    expect([row.earlierSlotOptIn, row.sameDayCallOptIn, row.optInSource]).toEqual([1, 1, "phone"]);
    // The second consent means nothing without the first.
    await setVisitConsent({
      visitId: "v-p",
      earlier: false,
      sameDay: true,
      source: "staff",
      now: NOW,
    });
    row = await visitRow("v-p");
    expect([row.earlierSlotOptIn, row.sameDayCallOptIn]).toEqual([0, 0]);
  });
});

describe("the edges", () => {
  test("an unclear answer is asked once, then left to a person; a question is not the queue's", async () => {
    await freedSlot(3 * DAY);
    await candidate("p", NOW + 20 * DAY);
    await runSlotQueue(NOW);
    expect(await handleQueueSms("p", "A czy to ten sam gabinet?", NOW + MIN)).toBe(false);
    expect(await handleQueueSms("p", "jestem w pracy", NOW + 2 * MIN)).toBe(true);
    expect((await smsTo("p")).some((m) => m.startsWith("Nie mamy pewności"))).toBe(true);
    expect(await handleQueueSms("p", "no nie wiem sama", NOW + 3 * MIN)).toBe(false);
    // The offer is still good.
    expect(await handleQueueSms("p", "TAK", NOW + 4 * MIN)).toBe(true);
    expect((await releaseOf("gone")).status).toBe("filled");
  });

  test("a TAK after the time to answer moves nothing", async () => {
    await freedSlot(3 * DAY);
    await candidate("p", NOW + 20 * DAY);
    await runSlotQueue(NOW);
    await runSlotQueue(NOW + 2 * HOUR + MIN);
    expect(await handleQueueSms("p", "TAK", NOW + 2 * HOUR + 2 * MIN)).toBe(true);
    expect((await smsTo("p")).some((m) => m.startsWith("Ta oferta jest już nieaktualna"))).toBe(
      true,
    );
    expect((await releaseOf("gone")).status).toBe("open");
    expect((await visitRow("v-p")).systemStatus).toBe("booked");
  });

  test("with approval switched on the reception confirms the move", async () => {
    await saveSlotQueueSettings({ requireStaffApproval: true }, NOW);
    await freedSlot(3 * DAY);
    await candidate("p", NOW + 20 * DAY);
    await runSlotQueue(NOW);
    await handleQueueSms("p", "TAK", NOW + MIN);
    let release = await releaseOf("gone");
    expect(release.status).toBe("pending_move");
    expect((await visitRow("v-p")).systemStatus).toBe("booked");
    expect((await smsTo("p")).some((m) => m.startsWith("Dziękujemy. Rejestracja potwierdzi"))).toBe(
      true,
    );

    expect(await confirmMove(release.id, NOW + 10 * MIN)).toBe(true);
    release = await releaseOf("gone");
    expect(release.status).toBe("filled");
    expect((await visitRow("v-p")).systemStatus).toBe("cancelled");
    expect((await smsTo("p")).some((m) => m.startsWith("Potwierdzamy"))).toBe(true);
    expect((await releaseOf("v-p")).releaseReason).toBe("rescheduled_earlier");
  });

  test("a move that could not be made gives the slot back to the queue", async () => {
    await saveSlotQueueSettings({ requireStaffApproval: true }, NOW);
    await freedSlot(3 * DAY);
    await candidate("p", NOW + 20 * DAY);
    await candidate("q", NOW + 21 * DAY);
    await runSlotQueue(NOW);
    await handleQueueSms("p", "TAK", NOW + MIN);
    const release = await releaseOf("gone");
    expect(await failMove(release.id, NOW + 5 * MIN)).toBe(true);
    expect((await releaseOf("gone")).status).toBe("open");
    expect((await smsTo("p")).some((m) => m.startsWith("Niestety nie udało się"))).toBe(true);
    expect((await visitRow("v-p")).systemStatus).toBe("booked");
  });

  test("a slot booked past the queue is closed, not offered", async () => {
    await freedSlot(3 * DAY);
    await candidate("p", NOW + 20 * DAY);
    // Somebody was booked into the very slot at the desk.
    await person("walkin");
    await visit("v-walkin", "walkin", NOW + 3 * DAY);
    await runSlotQueue(NOW);
    const release = await releaseOf("gone");
    expect(release.status).toBe("filled");
    expect(release.filledVia).toBe("outside");
    expect((await sms()).length).toBe(0);
  });

  test("the reception can stop the machine, take the slot, add one", async () => {
    await freedSlot(3 * DAY);
    await candidate("p", NOW + 20 * DAY);
    await candidate("q", NOW + 21 * DAY);
    await runSlotQueue(NOW);
    const release = await releaseOf("gone");
    await pauseRelease(release.id, true);
    await runSlotQueue(NOW + 2 * HOUR + MIN);
    // Stopped: the wave ran out and no other went out.
    expect((await offersOf(release.id)).length).toBe(2);
    expect((await loadSlotPanel(NOW + 3 * HOUR)).releases[0].paused).toBe(true);

    expect(await takeReleaseManually(release.id, NOW + 3 * HOUR)).toBe(true);
    expect((await releaseOf("gone")).filledVia).toBe("manual");

    const added = await addStaffRelease({
      doctor: DOCTOR,
      service: "Ortopeda",
      startsAt: NOW + 6 * DAY,
      now: NOW + DAY,
    });
    expect(added.releaseReason).toBe("staff");
    await runSlotQueue(NOW + DAY);
    expect((await offersOf(added.id)).length).toBe(2);
  });

  test("switching the queue on does not blame old cancellations, and off means off", async () => {
    await saveSlotQueueSettings({ enabled: false }, NOW);
    await freedSlot(2 * HOUR, "old-late");
    await freedSlot(3 * DAY, "old-far");
    expect((await runSlotQueue(NOW)).enabled).toBe(false);
    expect((await db().select().from(slotReleases)).length).toBe(0);

    await saveSlotQueueSettings({ enabled: true }, NOW);
    await runSlotQueue(NOW + MIN);
    const late = await releaseOf("old-late");
    expect(late.status).toBe("expired");
    expect(late.lostReason).toBe("");
    expect((await releaseOf("old-far")).status).toBe("open");
    expect(await lateCancellations("p-old-late")).toBe(0);
    expect((await loadQueueReport(30, NOW + 2 * MIN)).totals.lost).toBe(0);
  });

  test("an accepted offer is honoured once, however often it is sent", async () => {
    await freedSlot(3 * DAY);
    await candidate("p", NOW + 20 * DAY);
    await runSlotQueue(NOW);
    const offer = (await offersOf())[0];
    const first = await acceptOffer(offer.id, NOW + MIN, "TAK");
    const again = await acceptOffer(offer.id, NOW + 2 * MIN, "TAK");
    expect(first.result).toBe("filled");
    expect(again.result).toBe("expired");
    const inSlot = (await db().select().from(contactVisits)).filter(
      (v) => v.startsAt === NOW + 3 * DAY && v.systemStatus !== "cancelled",
    );
    expect(inSlot.length).toBe(1);
  });
});
