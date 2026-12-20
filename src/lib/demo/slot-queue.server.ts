/**
 * The earlier-slot queue in the demo: switched on from the first minute, with
 * consents on the upcoming visits and three weeks of history for its report —
 * and synthetic patients who answer the offers and the consent question the
 * way people do: some say yes, some no, most say nothing.
 *
 * Nothing here sends anything: the queue's SMS go to the demo outbox like
 * every other message, and the answers are written straight into the inbox.
 */
import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, like } from "drizzle-orm";
import { getDb } from "../db/client.server";
import { appSettings, contactVisits, slotOffers, slotReleases } from "../db/schema";
import type { SlotOfferRow, SlotReleaseRow } from "../db/schema";
import { recordInboundMessage } from "../inbox/inbox.server";
import { saveSlotQueueSettings } from "../slots/engine.server";
import { demoText } from "./language";
import { hashUnit } from "./synthetic";
import { warsawAt } from "./seed.server";
import { sameDoctor } from "../slots/candidates";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Of the patients offered a slot by SMS: who takes it, who declines, who asks back. */
export const OFFER_FATES = { accept: 0.22, decline: 0.12, unclear: 0.05 };
/** Of the patients asked for the consent by SMS. */
export const CONSENT_FATES = { yes: 0.5, no: 0.15 };

const YES = demoText("TAK", "YES");
const NO = demoText("Nie, dziękuję", "No, thank you");
const UNCLEAR = demoText("jestem teraz w pracy", "at work right now");

/**
 * How the queue's past looked — one row per freed slot: days ago, the window,
 * how it ended, and the offers made. Enough for every number of the report.
 */
const HISTORY: {
  daysAgo: number;
  window: "A" | "B" | "C";
  end: "sms" | "staff_call" | "outside" | "late_cancel" | "no_acceptance" | "no_candidates";
  minutesToFill?: number;
  daysEarlier?: number;
  offers: [SlotOfferRow["channel"], SlotOfferRow["status"]][];
}[] = [
  {
    daysAgo: 20,
    window: "A",
    end: "sms",
    minutesToFill: 14,
    daysEarlier: 12,
    offers: [
      ["sms", "accepted"],
      ["sms", "taken_by_other"],
      ["sms", "expired"],
      ["sms", "expired"],
      ["sms", "declined"],
    ],
  },
  { daysAgo: 19, window: "C", end: "late_cancel", offers: [] },
  {
    daysAgo: 18,
    window: "A",
    end: "sms",
    minutesToFill: 133,
    daysEarlier: 21,
    offers: [
      ["sms", "expired"],
      ["sms", "expired"],
      ["sms", "expired"],
      ["sms", "declined"],
      ["sms", "expired"],
      ["sms", "accepted"],
      ["sms", "taken_by_other"],
    ],
  },
  {
    daysAgo: 16,
    window: "B",
    end: "staff_call",
    minutesToFill: 26,
    daysEarlier: 9,
    offers: [
      ["staff_call", "no_answer"],
      ["staff_call", "accepted"],
      ["staff_call", "taken_by_other"],
    ],
  },
  {
    daysAgo: 15,
    window: "A",
    end: "no_acceptance",
    offers: [
      ["sms", "expired"],
      ["sms", "expired"],
      ["sms", "declined"],
      ["sms", "expired"],
    ],
  },
  {
    daysAgo: 13,
    window: "A",
    end: "sms",
    minutesToFill: 41,
    daysEarlier: 16,
    offers: [
      ["sms", "accepted"],
      ["sms", "expired"],
      ["sms", "taken_by_other"],
      ["sms", "expired"],
      ["sms", "expired"],
    ],
  },
  {
    daysAgo: 12,
    window: "A",
    end: "outside",
    offers: [
      ["sms", "taken_by_other"],
      ["sms", "taken_by_other"],
    ],
  },
  { daysAgo: 11, window: "C", end: "late_cancel", offers: [] },
  {
    daysAgo: 9,
    window: "B",
    end: "no_acceptance",
    offers: [
      ["staff_call", "no_answer"],
      ["staff_call", "declined"],
    ],
  },
  {
    daysAgo: 8,
    window: "A",
    end: "sms",
    minutesToFill: 9,
    daysEarlier: 6,
    offers: [
      ["sms", "accepted"],
      ["sms", "taken_by_other"],
      ["sms", "taken_by_other"],
    ],
  },
  {
    daysAgo: 6,
    window: "A",
    end: "sms",
    minutesToFill: 72,
    daysEarlier: 27,
    offers: [
      ["sms", "declined"],
      ["sms", "expired"],
      ["sms", "accepted"],
      ["sms", "expired"],
      ["sms", "expired"],
    ],
  },
  { daysAgo: 5, window: "A", end: "no_candidates", offers: [] },
  {
    daysAgo: 4,
    window: "B",
    end: "staff_call",
    minutesToFill: 18,
    daysEarlier: 14,
    offers: [
      ["staff_call", "accepted"],
      ["staff_call", "taken_by_other"],
    ],
  },
  {
    daysAgo: 3,
    window: "A",
    end: "sms",
    minutesToFill: 37,
    daysEarlier: 11,
    offers: [
      ["sms", "expired"],
      ["sms", "accepted"],
      ["sms", "expired"],
      ["sms", "taken_by_other"],
      ["sms", "expired"],
    ],
  },
  { daysAgo: 2, window: "C", end: "late_cancel", offers: [] },
  {
    daysAgo: 1,
    window: "A",
    end: "sms",
    minutesToFill: 22,
    daysEarlier: 8,
    offers: [
      ["sms", "accepted"],
      ["sms", "taken_by_other"],
      ["sms", "expired"],
      ["sms", "expired"],
    ],
  },
];

/**
 * Called by the demo reset, after the visits are in place: the queue's
 * settings, the consents on upcoming visits, and its history.
 */
export async function seedSlotQueue(now: number): Promise<void> {
  const db = getDb();
  // As if the clinic had switched the queue on a month ago — and whatever a
  // visitor did to the settings yesterday is gone.
  await db.delete(appSettings).where(like(appSettings.key, "slot_queue.%"));
  const since = now - 30 * DAY;
  await saveSlotQueueSettings({ enabled: true, askConsentBySms: true }, since);
  await db
    .insert(appSettings)
    .values({ key: "slot_queue.baseline", value: String(since) })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: String(since) } });

  const visits = await db.select().from(contactVisits);
  const upcoming = visits
    .filter((v) => v.startsAt !== null && v.startsAt > now && v.systemStatus !== "cancelled")
    .sort((a, b) => (a.startsAt as number) - (b.startsAt as number) || a.id.localeCompare(b.id));

  // Three in five agreed to earlier slots, half of those to a call on the day
  // too. Everybody was asked at booking — the seed leaves nobody to be asked
  // by SMS; only visits the simulator brings in from the booking system are.
  for (const [i, v] of upcoming.entries()) {
    const optIn = i % 5 < 3;
    await db
      .update(contactVisits)
      .set({
        earlierSlotOptIn: optIn ? 1 : 0,
        sameDayCallOptIn: optIn && i % 2 === 0 ? 1 : 0,
        optInSource: i % 3 === 0 ? "phone" : "online",
        optInAt: optIn ? v.createdAt : null,
        consentDialog: "done",
      })
      .where(eq(contactVisits.id, v.id));
  }
  // The slots the seed freed have somebody to be offered to from the first
  // minute: the patients with a later visit at that doctor and site agreed.
  const freed = visits.filter(
    (v) => v.startsAt !== null && v.startsAt > now && v.systemStatus === "cancelled",
  );
  for (const [i, v] of upcoming.entries()) {
    const fits = freed.some(
      (f) =>
        sameDoctor(v.doctor, f.doctor) &&
        v.location === f.location &&
        (v.startsAt as number) > (f.startsAt as number) &&
        v.contactId !== f.contactId,
    );
    if (!fits) continue;
    await db
      .update(contactVisits)
      .set({
        earlierSlotOptIn: 1,
        sameDayCallOptIn: i % 2 === 0 ? 1 : 0,
        optInSource: i % 3 === 0 ? "phone" : "online",
        optInAt: v.createdAt,
      })
      .where(eq(contactVisits.id, v.id));
  }
  // The seed's own cancellations were asked too — nothing left to ask.
  await db
    .update(contactVisits)
    .set({ consentDialog: "done" })
    .where(eq(contactVisits.consentDialog, ""));

  if (upcoming.length === 0) return;
  const releases: SlotReleaseRow[] = [];
  const offers: SlotOfferRow[] = [];
  HISTORY.forEach((h, n) => {
    // Shaped like a real visit of this clinic: its doctor, service and price.
    const like = upcoming[(n * 7) % upcoming.length];
    // In the clinic's hours, both the slot and the moment it was freed: an
    // afternoon slot, cancelled days before (A), that morning (B) or an hour
    // or two ahead (C).
    const lead =
      h.window === "A"
        ? (2 + (n % 2)) * DAY + (1 + (n % 4)) * HOUR
        : h.window === "B"
          ? (4 + (n % 3)) * HOUR
          : (1 + (n % 2)) * HOUR;
    const startsAt = warsawAt(
      now,
      -h.daysAgo + (h.window === "A" ? 2 + (n % 2) : 0),
      13 + (n % 5),
      [0, 20, 40][n % 3],
    );
    const releasedAt = startsAt - lead;
    const filled = h.end === "sms" || h.end === "staff_call" || h.end === "outside";
    const closedAt = filled
      ? releasedAt + (h.minutesToFill ?? 60) * MIN
      : h.end === "late_cancel"
        ? releasedAt
        : startsAt - 3 * HOUR;
    const id = `demo-release-${n}`;
    const winner = upcoming[(n * 11 + 3) % upcoming.length];
    releases.push({
      id,
      visitId: `demo-freed-${n}`,
      contactId: like.contactId,
      doctor: like.doctor,
      service: like.specialization || like.title,
      title: like.title,
      location: like.location,
      startsAt,
      durationMin: null,
      releasedAt,
      releaseReason: n % 6 === 5 ? "rescheduled_earlier" : "cancelled",
      releaseWindow: h.window,
      status: filled ? "filled" : "lost",
      filledByVisitId: null,
      filledByContactId: filled && h.end !== "outside" ? winner.contactId : null,
      filledAt: filled ? closedAt : null,
      filledVia: filled ? h.end : "",
      daysEarlier: h.daysEarlier ?? null,
      lostReason: filled ? "" : (h.end as SlotReleaseRow["lostReason"]),
      closedAt,
      valueGrosze: like.priceGrosze,
      paused: 0,
      waveNo: Math.ceil(h.offers.length / 5),
    });
    h.offers.forEach(([channel, status], k) => {
      const who = status === "accepted" ? winner : upcoming[(n * 13 + k * 5 + 1) % upcoming.length];
      const sentAt = releasedAt + Math.floor(k / 5) * 2 * HOUR + MIN;
      offers.push({
        id: `demo-offer-${n}-${k}`,
        releaseId: id,
        visitId: who.id,
        contactId: who.contactId,
        channel,
        waveNo: Math.floor(k / 5) + 1,
        sentAt,
        expiresAt: sentAt + 2 * HOUR,
        status,
        respondedAt: status === "accepted" || status === "declined" ? sentAt + 10 * MIN : null,
        rawResponse: "",
        staffReason: channel === "staff_call" ? "no_voicebot" : "",
        daysEarlier: h.daysEarlier ?? 7,
        clarifiedAt: null,
      });
    });
  });
  await db.insert(slotReleases).values(releases);
  for (let i = 0; i < offers.length; i += 40) {
    await db.insert(slotOffers).values(offers.slice(i, i + 40));
  }
}

export interface QueueAnswers {
  offerReplies: number;
  consentReplies: number;
}

/** A patient's SMS, as the inbound webhook would record it. */
async function smsFrom(contactId: string, body: string, key: string, now: number): Promise<void> {
  await recordInboundMessage({
    contactId,
    channel: "sms",
    subject: "SMS",
    body,
    source: "sms",
    externalId: `demo-queue-${key}-${randomUUID()}`,
    occurredAt: now,
  });
}

/**
 * One simulator step of the patients' side: offers and consent questions that
 * have been out for a few minutes get the answer their id fixes — the same
 * offer always meets the same patient mood, whichever step looks at it.
 */
export async function answerQueueMessages(now: number): Promise<QueueAnswers> {
  const db = getDb();
  const out: QueueAnswers = { offerReplies: 0, consentReplies: 0 };

  const open = await db
    .select()
    .from(slotOffers)
    .where(
      and(
        eq(slotOffers.status, "sent"),
        eq(slotOffers.channel, "sms"),
        gt(slotOffers.expiresAt, now),
      ),
    );
  for (const offer of open) {
    const fate = hashUnit(`offer:${offer.id}`);
    // Two to fifteen minutes to pick up the phone.
    const after = (2 + Math.floor(hashUnit(`delay:${offer.id}`) * 13)) * MIN;
    if (now - offer.sentAt < after) continue;
    if (fate < OFFER_FATES.accept) {
      await smsFrom(offer.contactId, YES, offer.id, now);
    } else if (fate < OFFER_FATES.accept + OFFER_FATES.decline) {
      await smsFrom(offer.contactId, NO, offer.id, now);
    } else if (fate < OFFER_FATES.accept + OFFER_FATES.decline + OFFER_FATES.unclear) {
      // Says something vague first, then — asked again — takes the slot.
      await smsFrom(offer.contactId, offer.clarifiedAt === null ? UNCLEAR : YES, offer.id, now);
    } else {
      continue;
    }
    out.offerReplies++;
  }

  const asked = await db
    .select()
    .from(contactVisits)
    .where(inArray(contactVisits.consentDialog, ["earlier", "same_day"]));
  for (const visit of asked) {
    if (visit.consentAskedAt === null) continue;
    const stage = visit.consentDialog;
    const after = (2 + Math.floor(hashUnit(`delay:${visit.id}:${stage}`) * 13)) * MIN;
    if (now - visit.consentAskedAt < after) continue;
    const fate = hashUnit(`consent:${visit.id}:${stage}`);
    if (fate < CONSENT_FATES.yes) await smsFrom(visit.contactId, YES, visit.id, now);
    else if (fate < CONSENT_FATES.yes + CONSENT_FATES.no)
      await smsFrom(visit.contactId, NO, visit.id, now);
    else {
      // Silence — and the question stops waiting, so this visit is looked at once.
      await db
        .update(contactVisits)
        .set({ consentDialog: "done" })
        .where(eq(contactVisits.id, visit.id));
      continue;
    }
    out.consentReplies++;
  }
  return out;
}
