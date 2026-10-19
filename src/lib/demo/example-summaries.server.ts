import { and, desc, eq, gte, inArray, like } from "drizzle-orm";
import { getDb } from "../db/client.server";
import { agentScores, contactVisits, contacts, inboxThreads } from "../db/schema";
import { contactFacts, factsFingerprint, summaryCandidates } from "../ai/contact-agent.server";
import { getAiConfig } from "../ai/settings.server";
import { storeSummary } from "../ai/summary-cache.server";
import { exampleSummary, type ExampleVisit } from "./example-summary";
import { NPS_FIELD, VIP_TAG } from "./scenarios";

/**
 * Prepared summaries for the patients a visitor is likely to open first —
 * today's and tomorrow's visits, the high-risk list, VIPs, the inbox — so the
 * card has something to show before the model has run once. Stored as
 * `source: "example"` and labelled so on the card; the background pass of
 * 2.29.0 replaces them with the model's own for today's and tomorrow's
 * patients, and "Podsumuj ponownie" asks the model for real.
 *
 * The fingerprint is the one a model summary would get from the same facts,
 * so the card says "data changed" exactly when it would for a real one.
 */

const PER_GROUP = 12;
const MAX = 45;

async function pickContacts(now: number): Promise<string[]> {
  const db = getDb();
  const ids: string[] = [];
  const add = (list: string[]) => {
    for (const id of list.slice(0, PER_GROUP)) if (!ids.includes(id)) ids.push(id);
  };
  add(await summaryCandidates(now));
  add(
    (
      await db
        .select({ id: agentScores.contactId })
        .from(agentScores)
        .where(and(eq(agentScores.kind, "no-show"), gte(agentScores.score, 0.3)))
        .orderBy(desc(agentScores.score))
        .limit(PER_GROUP)
    ).map((r) => r.id),
  );
  add(
    (
      await db
        .select({ id: inboxThreads.contactId })
        .from(inboxThreads)
        .orderBy(desc(inboxThreads.lastMessageAt))
        .limit(PER_GROUP)
    ).map((r) => r.id),
  );
  add(
    (
      await db
        .select({ id: contacts.id })
        .from(contacts)
        .where(like(contacts.tags, `%"${VIP_TAG}"%`))
        .limit(PER_GROUP)
    ).map((r) => r.id),
  );
  return ids.slice(0, MAX);
}

function stateOf(v: typeof contactVisits.$inferSelect, now: number): string {
  if (v.systemStatus === "cancelled" || v.stateEventSent === "cancelled") return "cancelled";
  if (v.stateEventSent === "no_show") return "no_show";
  if (v.stateEventSent === "completed" || v.systemStatus === "completed") return "completed";
  return (v.startsAt ?? 0) > now ? "booked" : "no_show";
}

export async function seedExampleSummaries(now = Date.now()): Promise<number> {
  const db = getDb();
  const ids = await pickContacts(now);
  if (ids.length === 0) return 0;
  const { model } = await getAiConfig();
  const people = await db.select().from(contacts).where(inArray(contacts.id, ids));
  const visits = await db.select().from(contactVisits).where(inArray(contactVisits.contactId, ids));
  const threads = await db.select().from(inboxThreads).where(inArray(inboxThreads.contactId, ids));
  let written = 0;
  for (const c of people) {
    const facts = await contactFacts(c.id, now);
    if (!facts) continue;
    const mine: ExampleVisit[] = visits
      .filter((v) => v.contactId === c.id && v.startsAt !== null)
      .map((v) => ({ title: v.title, startsAt: v.startsAt as number, state: stateOf(v, now) }));
    const text = exampleSummary(
      {
        firstName: c.firstName,
        createdAt: c.createdAt,
        status: c.status,
        source: c.source,
        visits: mine,
        tags: c.tags ?? [],
        consentEmail: c.consentEmail === 1,
        consentSms: c.consentSms === 1,
        hasPhone: !!c.phone.trim(),
        nps: String((c.customFields ?? {})[NPS_FIELD] ?? ""),
        unanswered: threads.some(
          (th) => th.contactId === c.id && th.lastDirection === "in" && th.status !== "closed",
        ),
      },
      now,
    );
    await storeSummary({
      contactId: c.id,
      text,
      fingerprint: factsFingerprint(facts, model),
      model: "",
      source: "example",
      tokensIn: null,
      tokensOut: null,
      createdAt: now,
    });
    written++;
  }
  return written;
}
