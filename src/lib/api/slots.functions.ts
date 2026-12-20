import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { allowReporter, requireUser } from "./require-user";
import { t } from "@/lib/i18n";

/**
 * The earlier-slot queue for the reception: the list of freed slots with who
 * was asked, the calls waiting for a person, the report and the settings.
 * The engine itself runs on the engine clock — see `slots/engine.server.ts`.
 */

/** Freed slots: the open ones, the ones waiting for a move, and the last week's closed ones. */
export const getSlotPanel = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .handler(async () => {
    const { loadSlotPanel } = await import("../slots/panel.server");
    return loadSlotPanel();
  });

export const getSlotQueueReport = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .inputValidator(z.object({ days: z.number().int().min(1).max(366) }))
  .handler(async ({ data }) => {
    const { loadQueueReport } = await import("../slots/panel.server");
    return loadQueueReport(data.days);
  });

export const getSlotQueueSettings = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .handler(async () => {
    const { getSlotQueueSettings: read } = await import("../slots/engine.server");
    return read();
  });

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const HOURS = z.object({ from: HHMM, to: HHMM });

const SETTINGS_PATCH = z
  .object({
    enabled: z.boolean(),
    lostThresholdMinutes: z.number().int().min(0).max(1440),
    waveSize: z.number().int().min(1).max(20),
    offerExpiryMinutes: z.object({
      far: z.number().int().min(5).max(1440),
      near: z.number().int().min(5).max(1440),
      tomorrow: z.number().int().min(5).max(1440),
    }),
    maxOffersWithoutResponse: z.number().int().min(1).max(100),
    smsSendHours: HOURS,
    callHours: HOURS,
    matchBy: z.enum(["provider", "service", "both"]),
    routeToStaff: z.object({
      age65: z.boolean(),
      firstVisit: z.boolean(),
      priorityServices: z.boolean(),
      hungUpBefore: z.boolean(),
    }),
    priorityServices: z.array(z.string().max(80)).max(40),
    expensiveFromGrosze: z.number().int().min(0).nullable(),
    voicebotEnabled: z.boolean(),
    requireStaffApproval: z.boolean(),
    askConsentBySms: z.boolean(),
    notifyOthersWhenTaken: z.enum(["on_reply", "all"]),
  })
  .partial();

/** Administrator only: the queue writes to patients, so who turns it on is a decision. */
export const saveSlotQueueSettings = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(SETTINGS_PATCH)
  .handler(async ({ data, context }) => {
    if (context.user.role !== "admin") {
      throw new Error(t("Ustawienia kolejki terminów zmienia administrator."));
    }
    const { saveSlotQueueSettings: save } = await import("../slots/engine.server");
    return save(data);
  });

const ID = z.object({ id: z.string().min(1).max(80) });

/** How a call from the reception's list ended. */
export const recordSlotCall = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(
    z.object({
      offerId: z.string().min(1).max(80),
      outcome: z.enum(["accepted", "declined", "no_answer"]),
    }),
  )
  .handler(async ({ data }) => {
    const { recordCallOutcome } = await import("../slots/engine.server");
    const out = await recordCallOutcome(data.offerId, data.outcome);
    return { result: out.result };
  });

/** Stops or restarts the automation for one slot. */
export const pauseSlotRelease = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(ID.extend({ paused: z.boolean() }))
  .handler(async ({ data }) => {
    const { pauseRelease } = await import("../slots/engine.server");
    return { ok: await pauseRelease(data.id, data.paused) };
  });

/** The reception booked somebody into the slot by hand. */
export const takeSlotManually = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(ID)
  .handler(async ({ data }) => {
    const { takeReleaseManually } = await import("../slots/engine.server");
    return { ok: await takeReleaseManually(data.id) };
  });

/** An SMS offer sent by hand to one visit — only a visit with the consent. */
export const sendSlotOffer = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(ID.extend({ visitId: z.string().min(1).max(80) }))
  .handler(async ({ data }) => {
    const { sendManualOffer } = await import("../slots/engine.server");
    return { result: await sendManualOffer(data.id, data.visitId) };
  });

/** The visit was moved in the booking system (or the move is approved). */
export const confirmSlotMove = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(ID)
  .handler(async ({ data }) => {
    const { confirmMove } = await import("../slots/engine.server");
    return { ok: await confirmMove(data.id) };
  });

/** The move could not be made: the patient keeps the old visit. */
export const failSlotMove = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(ID)
  .handler(async ({ data }) => {
    const { failMove } = await import("../slots/engine.server");
    return { ok: await failMove(data.id) };
  });

/** A patient's upcoming visits with the two earlier-slot consents. */
export const getVisitConsents = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .inputValidator(z.object({ contactId: z.string().min(1).max(80) }))
  .handler(async ({ data }) => {
    const { visitConsents } = await import("../slots/panel.server");
    return visitConsents(data.contactId);
  });

/** The reception records the patient's two answers for one visit. */
export const setVisitConsent = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(
    z.object({
      visitId: z.string().min(1).max(80),
      earlier: z.boolean(),
      sameDay: z.boolean(),
      source: z.enum(["phone", "staff"]),
    }),
  )
  .handler(async ({ data }) => {
    const { setVisitConsent: save } = await import("../slots/engine.server");
    return { ok: await save(data) };
  });

/** A free slot added by the reception — no cancelled visit stands for it. */
export const addFreeSlot = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(
    z.object({
      doctor: z.string().min(1).max(120),
      service: z.string().max(120),
      location: z.string().max(120).optional(),
      startsAt: z.number().int(),
      durationMin: z.number().int().min(5).max(600).nullable().optional(),
    }),
  )
  .handler(async ({ data }) => {
    if (data.startsAt <= Date.now()) throw new Error(t("Termin musi być w przyszłości."));
    const { addStaffRelease } = await import("../slots/engine.server");
    const row = await addStaffRelease(data);
    return { id: row.id, status: row.status };
  });
