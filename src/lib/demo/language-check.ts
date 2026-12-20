/**
 * An English demo, reset and run for a while — what `language.test.ts` checks.
 *
 * Runs in a process of its own: the demo's data reads `PRM_LOCALE` once, when
 * its modules load, and the test preload pins the test run to Polish. Prints
 * one JSON line: every Polish text found in what a visitor reads, and every
 * segment left without members (an English name that no longer matches the
 * English data would leave one empty).
 */
import { getDb } from "../db/client.server";
import {
  automations,
  campaigns,
  caseMessages,
  cases,
  patientRecommendations,
  contactFieldDefs,
  contactVisits,
  contacts,
  contentItems,
  doctors,
  emailSenders,
  emailSettings,
  inboxMessages,
  knowledgeEntries,
  knowledgeGaps,
  segments,
  smsSenders,
} from "../db/schema";
import { segmentMembers } from "../segments/segments.server";
import { resetDemo } from "./seed.server";
import { simulateStep } from "./simulator.server";
import { DEMO_SEGMENTS } from "./scenarios";
import { SYNTHETIC_SURNAMES, rng } from "./synthetic";

globalThis.fetch = (async () => {
  throw new Error("network is off in this check");
}) as unknown as typeof fetch;

// The real clock: segment membership ("has an upcoming visit") is read at the
// time of the check, so a fixed date here goes stale as the calendar moves on.
const NOW = Date.now();
await resetDemo(NOW);
const r = rng(7);
for (let i = 1; i <= 120; i++) await simulateStep(NOW + i * 3 * 60_000, r);

const db = getDb();
const texts: [string, unknown][] = [
  ["automations", await db.select().from(automations)],
  ["content_items", await db.select().from(contentItems)],
  ["segments", await db.select().from(segments)],
  ["campaigns", await db.select().from(campaigns)],
  ["knowledge_entries", await db.select().from(knowledgeEntries)],
  ["knowledge_gaps", await db.select().from(knowledgeGaps)],
  ["email_settings", await db.select().from(emailSettings)],
  ["email_senders", await db.select().from(emailSenders)],
  ["sms_senders", await db.select().from(smsSenders)],
  ["contact_field_defs", await db.select().from(contactFieldDefs)],
  [
    "contact_visits",
    await db
      .select({
        title: contactVisits.title,
        specialization: contactVisits.specialization,
        doctor: contactVisits.doctor,
        location: contactVisits.location,
        source: contactVisits.source,
      })
      .from(contactVisits),
  ],
  ["doctors", await db.select({ name: doctors.name, spec: doctors.specialization }).from(doctors)],
  ["contacts.tags", await db.select({ tags: contacts.tags }).from(contacts)],
  ["cases", await db.select({ title: cases.title }).from(cases)],
  [
    "case_messages",
    await db.select({ body: caseMessages.body, note: caseMessages.note }).from(caseMessages),
  ],
  [
    "patient_recommendations",
    await db.select({ body: patientRecommendations.body }).from(patientRecommendations),
  ],
  [
    "inbox_messages",
    await db
      .select({ subject: inboxMessages.subject, body: inboxMessages.body })
      .from(inboxMessages),
  ],
];

// People's names stay Polish on purpose (see synthetic.ts); the engine's
// condition operators are stored values, translated where they are shown.
const names = [...SYNTHETIC_SURNAMES.flat(), "Paweł", "Michał", "Łukasz", "Stanisław"];
const polish =
  /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]|\b(Przychodni|Filia|Kardiolog|Pediatria\b|Szczepi|Rejestracj|Rezerwacj|Konsultacj|Pakiet|Dzien|Formularz|wizyt)/;
const offending: string[] = [];
for (const [table, rows] of texts) {
  for (const row of rows as unknown[]) {
    let text = JSON.stringify(row).replace(/"operator":"[^"]*"/g, "");
    for (const n of names) text = text.split(n).join("");
    const hit = text.match(new RegExp(`.{0,40}(${polish.source}).{0,40}`));
    if (hit) offending.push(`${table}: ${hit[0]}`);
  }
}

const emptySegments: string[] = [];
for (const seg of DEMO_SEGMENTS)
  if ((await segmentMembers(seg.id, 500)).length === 0) emptySegments.push(seg.name);

const rows = Object.fromEntries(texts.map(([table, list]) => [table, (list as unknown[]).length]));
console.log(
  JSON.stringify({ offending: [...new Set(offending)].slice(0, 30), emptySegments, rows }),
);
process.exit(0);
