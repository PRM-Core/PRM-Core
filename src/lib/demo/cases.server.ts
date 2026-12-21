import { and, asc, desc, eq, gt, inArray, isNotNull, like, lt } from "drizzle-orm";
import { getDb } from "../db/client.server";
import { appSettings, cases, contacts, contactVisits, doctorContacts } from "../db/schema";
import {
  addRecommendation,
  approveDraft,
  closeCase,
  openDraft,
  routeInbound,
  saveCaseSettings,
  saveDoctorContact,
} from "../cases/engine.server";
import { recordInboundMessage } from "../inbox/inbox.server";
import {
  DEMO_DOCTORS,
  SYNTHETIC_EMAIL_DOMAIN,
  SYNTHETIC_PHONE_PREFIX,
  hashUnit,
} from "./synthetic";
import { demoText } from "./language";

/**
 * Cases in the demo: on, with the doctors reachable at synthetic numbers,
 * recommendations on recent patients' cards, a few days of cases written by
 * the engine itself — and doctors who answer, in `answerDoctorCases`, the way
 * the simulator's patients do: by a fate fixed by the case.
 *
 * Every message goes through the product's own entrances (the inbox for a
 * patient, `routeInbound` for a doctor), so what a visitor sees is what a
 * clinic would.
 */

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** The front desk of the demo's history — a name, not an account. */
const DESK = { id: "demo-desk", name: demoText("Rejestracja (demo)", "Front desk (demo)") };

/** Doctors' numbers: synthetic, and far from the patients' (which count up from 000000). */
export const doctorPhone = (i: number) => `${SYNTHETIC_PHONE_PREFIX}${990001 + i}`;
const doctorEmail = (i: number) =>
  `${demoText("lekarz", "doctor")}-${i + 1}@${SYNTHETIC_EMAIL_DOMAIN}`;

/** What a doctor writes after a visit — the agent quotes it, it does not invent it. */
const RECOMMENDATIONS = [
  demoText(
    "Opatrunek zmieniać co 2 dni. Po 5 dniach można go zdjąć, jeśli rana jest sucha.",
    "Change the dressing every 2 days. It can come off after 5 days if the wound is dry.",
  ),
  demoText(
    "Przez tydzień bez wysiłku fizycznego. Kontrola za 14 dni.",
    "No physical exercise for a week. Follow-up in 14 days.",
  ),
  demoText(
    "Lek przyjmować rano, po śniadaniu, przez 10 dni. Kontrola ciśnienia co 2 dni.",
    "Take the medicine in the morning, after breakfast, for 10 days. Check blood pressure every 2 days.",
  ),
  demoText(
    "Okłady z lodu 3 razy dziennie po 15 minut. Kąpiel pod prysznicem od trzeciego dnia.",
    "Ice packs 3 times a day for 15 minutes. Showering is fine from the third day.",
  ),
];

/** What patients ask after a visit — the questions that go to the doctor. */
export const MEDICAL_QUESTIONS = [
  demoText(
    "Czy mogę zdjąć opatrunek dzień później niż było zalecone?",
    "Can I take the dressing off a day later than recommended?",
  ),
  demoText("Czy po zabiegu mogę już brać prysznic?", "Can I shower already after the procedure?"),
  demoText(
    "Od wczoraj mam lekki obrzęk w miejscu szwów. Czy to normalne?",
    "Since yesterday the area around the stitches is slightly swollen. Is that normal?",
  ),
  demoText(
    "Czy mogę wrócić do biegania przed wizytą kontrolną?",
    "Can I go back to running before the follow-up visit?",
  ),
];

/** What a doctor writes back when there is no draft to approve. */
const DOCTOR_ANSWERS = [
  demoText(
    "Tak, można. Proszę obserwować ranę — przy zaczerwienieniu lub gorączce proszę zgłosić się do przychodni.",
    "Yes, that is fine. Please keep an eye on the wound — if it turns red or you have a fever, come to the clinic.",
  ),
  demoText(
    "Lekki obrzęk w pierwszych dniach jest normalny. Proszę stosować zimne okłady; jeśli narasta, proszę o wizytę.",
    "Slight swelling in the first days is normal. Please use cold packs; if it gets worse, please book a visit.",
  ),
  demoText(
    "Proszę jeszcze poczekać do wizyty kontrolnej — wtedy ocenimy, czy można wrócić do wysiłku.",
    "Please wait until the follow-up visit — we will then decide whether you can go back to exercise.",
  ),
];

/** How doctors react to a header and then to the question (fixed by the case). */
const HEADER_FATES = { accept: 0.72, decline: 0.08, toDesk: 0.05 } as const;
const ANSWER_OK = 0.6;

/** Patients with a completed visit in the last two weeks — the ones a doctor knows. */
async function recentPatients(now: number, limit: number) {
  const rows = await getDb()
    .select({
      contactId: contactVisits.contactId,
      doctor: contactVisits.doctor,
      at: contactVisits.startsAt,
    })
    .from(contactVisits)
    .innerJoin(contacts, eq(contacts.id, contactVisits.contactId))
    .where(
      and(
        eq(contactVisits.systemStatus, "completed"),
        isNotNull(contactVisits.startsAt),
        gt(contactVisits.startsAt, now - 14 * DAY),
        lt(contactVisits.startsAt, now - DAY),
        like(contacts.phone, `${SYNTHETIC_PHONE_PREFIX}%`),
      ),
    )
    .orderBy(asc(contactVisits.id));
  const seen = new Set<string>();
  const out: typeof rows = [];
  for (const r of rows) {
    if (seen.has(r.contactId)) continue;
    seen.add(r.contactId);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

async function patientSays(contactId: string, body: string, at: number) {
  await recordInboundMessage({
    contactId,
    channel: "sms",
    subject: "SMS",
    body,
    source: "sms",
    externalId: `demo-case-${contactId}-${at}`,
    occurredAt: at,
  });
}

const doctorSays = (i: number, body: string, at: number) =>
  routeInbound({ channel: "sms", from: doctorPhone(i), body, at });

async function latestCase(contactId: string) {
  return getDb()
    .select()
    .from(cases)
    .where(eq(cases.contactId, contactId))
    .orderBy(desc(cases.createdAt))
    .get();
}

/**
 * Called by the demo reset, after the visits: cases on, doctors reachable,
 * recommendations, and a history the engine writes itself.
 */
export async function seedCases(now: number): Promise<void> {
  const db = getDb();
  await db.delete(appSettings).where(eq(appSettings.key, "cases.settings"));
  await saveCaseSettings({
    enabled: true,
    // Synthetic data only: the doctor's answer may go by SMS, so a visitor sees it arrive.
    medicalViaEncryptedEmail: false,
    // Shorter than a clinic's, so a visitor sees a reminder within a visit to the demo.
    doctorMinutes: 60,
  });
  for (const [i, name] of DEMO_DOCTORS.entries()) {
    await saveDoctorContact({
      doctorName: name,
      phone: doctorPhone(i),
      email: doctorEmail(i),
      preferredChannel: "sms",
      smsEnabled: true,
      active: true,
    });
  }

  const people = await recentPatients(now, 16);
  // Recommendations on the cards of half of them — the agent's drafts quote these.
  for (const [i, p] of people.entries()) {
    if (i % 2 !== 0) continue;
    await addRecommendation(
      {
        contactId: p.contactId,
        doctor: p.doctor,
        body: RECOMMENDATIONS[i % RECOMMENDATIONS.length],
      },
      { id: "demo", name: p.doctor },
      (p.at ?? now) + HOUR,
    );
  }
  const doctorIndex = (name: string) => DEMO_DOCTORS.findIndex((d) => d === name);
  const at = (hoursAgo: number) => now - hoursAgo * HOUR;
  const pick = (i: number) => people[i % Math.max(1, people.length)];
  if (people.length === 0) return;

  // 1. Opening hours, two days ago: the agent answered itself.
  await patientSays(
    pick(1).contactId,
    demoText(
      "Dzień dobry, do której jesteście otwarci w sobotę?",
      "Hello, until what time are you open on Saturday?",
    ),
    at(50),
  );
  // 2. A question about the doctor's recommendations: the agent quoted them, the desk approved.
  {
    const p = pick(0);
    await patientSays(
      p.contactId,
      demoText(
        "Jak długo mam zmieniać opatrunek według zaleceń?",
        "How long should I keep changing the dressing, as the doctor recommended?",
      ),
      at(30),
    );
    const c = await latestCase(p.contactId);
    if (c && c.status === "pending_approval") await approveDraft(c.id, DESK, null, at(29.7));
  }
  // 3. A medical question the doctor answered in their own words.
  {
    const p = pick(3);
    const d = doctorIndex(p.doctor);
    await patientSays(p.contactId, MEDICAL_QUESTIONS[2], at(20));
    if (d >= 0) {
      const c = await latestCase(p.contactId);
      await doctorSays(d, c ? `${c.number} 1` : "1", at(19.5));
      await doctorSays(d, c ? `${c.number} ${DOCTOR_ANSWERS[1]}` : DOCTOR_ANSWERS[1], at(19));
    }
  }
  // 4. An unusual change: the desk corrected the agent's draft and sent it.
  {
    const p = pick(5);
    await patientSays(
      p.contactId,
      demoText(
        "Czy mogłabym przyjść z córką i jednocześnie zapisać mamę na wizytę u innego lekarza tego samego dnia?",
        "Could I come with my daughter and at the same time book my mother in with another doctor on the same day?",
      ),
      at(8),
    );
    const c = await latestCase(p.contactId);
    if (c && c.status === "pending_approval")
      await approveDraft(
        c.id,
        DESK,
        demoText(
          "Tak, to możliwe. Zadzwonimy dziś, żeby dobrać godziny obu wizyt.",
          "Yes, that is possible. We will call you today to match the times of both visits.",
        ),
        at(7.8),
      );
  }
  // 5. Chest pain, yesterday: the emergency number at once, and the desk closed it after calling.
  {
    const p = pick(7);
    await patientSays(
      p.contactId,
      demoText(
        "Od godziny bardzo boli mnie w klatce piersiowej i drętwieje ręka",
        "For an hour I have had bad chest pain and my arm is going numb",
      ),
      at(26),
    );
    const c = await latestCase(p.contactId);
    if (c) await closeCase(c.id, DESK, at(25.5));
  }
  // 6. Open, for the visitor: a draft waiting for the desk…
  await patientSays(
    pick(9).contactId,
    demoText(
      "Gdzie najlepiej zaparkować i czy parking jest płatny?",
      "Where is the best place to park, and is parking paid?",
    ),
    now - 4 * MIN,
  );
  // …a question just sent to a doctor (the simulator's doctor answers in a few minutes)…
  await patientSays(pick(11).contactId, MEDICAL_QUESTIONS[1], now - 6 * MIN);
  // …and a number nobody knows.
  await routeInbound({
    channel: "sms",
    from: `${SYNTHETIC_PHONE_PREFIX}98${String(Math.floor(hashUnit(String(now)) * 9000) + 1000)}`,
    body: demoText(
      "Dzień dobry, czy są już wyniki badań mojej mamy?",
      "Hello, are my mother's test results ready yet?",
    ),
    at: now - 12 * MIN,
  });
}

/**
 * Now and then a patient after a visit asks something only a doctor can
 * answer — so a visitor sees the doctor's side of cases at work. Chance by
 * the step's time, not the simulator's randomness: the other steps stay as
 * they were.
 */
export async function askDoctorSometimes(now: number): Promise<boolean> {
  const step = Math.floor(now / (3 * MIN));
  if (hashUnit(`ask-doctor:${step}`) >= 0.12) return false;
  const people = await recentPatients(now, 40);
  if (people.length === 0) return false;
  const p = people[Math.floor(hashUnit(`ask-who:${step}`) * people.length) % people.length];
  const open = await getDb()
    .select({ id: cases.id })
    .from(cases)
    .where(
      and(
        eq(cases.contactId, p.contactId),
        inArray(cases.status, ["doctor_offered", "doctor_accepted"]),
      ),
    )
    .get();
  if (open) return false;
  const q =
    MEDICAL_QUESTIONS[
      Math.floor(hashUnit(`ask-what:${step}`) * MEDICAL_QUESTIONS.length) % MEDICAL_QUESTIONS.length
    ];
  await patientSays(p.contactId, q, now);
  return true;
}

/**
 * The simulator's doctors: a few minutes after the header they answer 1, 2
 * or 3 (or stay silent — the clock then reminds them and hands the case to
 * the desk); after "1" they approve the agent's draft or write their own.
 */
export async function answerDoctorCases(now: number): Promise<number> {
  const db = getDb();
  const open = await db
    .select()
    .from(cases)
    .where(inArray(cases.status, ["doctor_offered", "doctor_accepted"]));
  if (open.length === 0) return 0;
  const contactsById = new Map(
    (await db.select().from(doctorContacts)).map((d) => [d.id, d] as const),
  );
  let answered = 0;
  for (const c of open) {
    const doctor = contactsById.get(c.assigneeId);
    const index = doctor ? DEMO_DOCTORS.findIndex((d) => d === doctor.doctorName) : -1;
    if (index < 0) continue;
    const key = `${c.id}:${c.status}:${c.awaiting}`;
    const delay = (2 + hashUnit(`${key}:delay`) * 8) * MIN;
    if (now < c.updatedAt + delay) continue;
    let reply: string | null = null;
    if (c.awaiting === "doctor_confirm") reply = demoText("TAK", "YES");
    else if (c.status === "doctor_offered") {
      const x = hashUnit(`${c.id}:header`);
      reply =
        x < HEADER_FATES.accept
          ? "1"
          : x < HEADER_FATES.accept + HEADER_FATES.decline
            ? "2"
            : x < HEADER_FATES.accept + HEADER_FATES.decline + HEADER_FATES.toDesk
              ? "3"
              : null;
    } else {
      const x = hashUnit(`${c.id}:answer`);
      const hasDraft = (await openDraft(c.id))?.status === "draft";
      reply =
        hasDraft && x < ANSWER_OK
          ? "OK"
          : DOCTOR_ANSWERS[
              Math.floor(hashUnit(`${c.id}:text`) * DOCTOR_ANSWERS.length) % DOCTOR_ANSWERS.length
            ];
    }
    // Silent doctors stay silent — once.
    if (!reply) continue;
    await doctorSays(index, `${c.number} ${reply}`, now);
    answered++;
  }
  return answered;
}
