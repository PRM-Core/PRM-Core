import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { allowReporter, requireUser } from "./require-user";
import { AUTO_TOPICS } from "../cases/settings";
import { t } from "@/lib/i18n";

/**
 * Cases for the front desk: the list, one case with its thread and draft,
 * the actions (approve, correct, forward to a doctor, take over, close,
 * assign to a patient), the patient card's "Communication", the doctors'
 * contacts and the settings. The engine runs on the engine clock and in the
 * inbound webhooks — see `cases/engine.server.ts`.
 */

type SessionUser = { id: string; firstName: string; lastName: string; email: string };
const actorOf = (u: SessionUser) => ({
  id: u.id,
  name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email,
});

const STATUS = z.enum([
  "",
  "open",
  "new",
  "agent_answered",
  "pending_approval",
  "doctor_offered",
  "doctor_accepted",
  "closed",
]);
const CATEGORY = z.enum([
  "",
  "organizational",
  "from_recommendations",
  "medical",
  "alarm",
  "unknown_sender",
]);

export const getCases = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .inputValidator(
    z.object({
      status: STATUS.optional(),
      assigneeType: z.enum(["", "agent", "staff", "doctor"]).optional(),
      category: CATEGORY.optional(),
      agentOnly: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { listCases } = await import("../cases/views.server");
    return listCases(data);
  });

export const getCase = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .inputValidator(z.object({ id: z.string().min(1).max(80) }))
  .handler(async ({ data }) => {
    const { loadCase } = await import("../cases/views.server");
    return loadCase(data.id);
  });

/** The number on the menu: cases waiting for the front desk. */
export const getPendingCaseCount = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .handler(async () => {
    const { getCaseSettings } = await import("../cases/engine.server");
    if (!(await getCaseSettings()).enabled) return { enabled: false, pending: 0 };
    const { pendingCaseCount } = await import("../cases/views.server");
    return { enabled: true, pending: await pendingCaseCount() };
  });

export const getContactCases = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .inputValidator(z.object({ contactId: z.string().min(1).max(80) }))
  .handler(async ({ data }) => {
    const { casesForContact } = await import("../cases/views.server");
    const { getDb } = await import("../db/client.server");
    const { patientRecommendations } = await import("../db/schema");
    const { desc, eq } = await import("drizzle-orm");
    const recommendations = await getDb()
      .select()
      .from(patientRecommendations)
      .where(eq(patientRecommendations.contactId, data.contactId))
      .orderBy(desc(patientRecommendations.createdAt));
    return { cases: await casesForContact(data.contactId), recommendations };
  });

const ID = z.object({ id: z.string().min(1).max(80) });

export const approveCaseDraft = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(
    z.object({ id: z.string().min(1).max(80), body: z.string().max(2000).nullable() }),
  )
  .handler(async ({ data, context }) => {
    const { approveDraft } = await import("../cases/engine.server");
    await approveDraft(data.id, actorOf(context.user), data.body);
    return { ok: true };
  });

export const replyInCase = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(z.object({ id: z.string().min(1).max(80), body: z.string().min(1).max(2000) }))
  .handler(async ({ data, context }) => {
    const { staffReply } = await import("../cases/engine.server");
    await staffReply(data.id, data.body, actorOf(context.user));
    return { ok: true };
  });

export const takeOverCase = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(ID)
  .handler(async ({ data, context }) => {
    const { takeOver } = await import("../cases/engine.server");
    await takeOver(data.id, actorOf(context.user));
    return { ok: true };
  });

export const forwardCaseToDoctor = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(
    z.object({ id: z.string().min(1).max(80), doctorContactId: z.string().min(1).max(80) }),
  )
  .handler(async ({ data, context }) => {
    const { forwardToDoctor } = await import("../cases/engine.server");
    await forwardToDoctor(data.id, data.doctorContactId, actorOf(context.user));
    return { ok: true };
  });

export const closeCaseFn = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(ID)
  .handler(async ({ data, context }) => {
    const { closeCase } = await import("../cases/engine.server");
    await closeCase(data.id, actorOf(context.user));
    return { ok: true };
  });

/** The desk cancels the visit a patient asked to cancel — where PRM Core holds the schedule. */
export const cancelCaseVisit = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(ID)
  .handler(async ({ data, context }) => {
    const { cancelVisitFromCase } = await import("../cases/engine.server");
    await cancelVisitFromCase(data.id, actorOf(context.user));
    return { ok: true };
  });

export const getVisitConfirmSettings = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .handler(async () => {
    const { getConfirmSettings } = await import("../visits/confirm.server");
    return getConfirmSettings();
  });

export const saveVisitConfirmSettings = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(
    z.object({
      enabled: z.boolean(),
      firstHours: z.number().int().min(2).max(336),
      repeatHours: z.number().int().min(0).max(168),
      skipIfBookedWithinHours: z.number().int().min(0).max(168),
      sendHours: z.object({ from: z.string().max(5), to: z.string().max(5) }),
    }),
  )
  .handler(async ({ data, context }) => {
    if (context.user.role !== "admin")
      throw new Error(t("Ustawienia potwierdzeń zmienia administrator."));
    const { saveConfirmSettings } = await import("../visits/confirm.server");
    return saveConfirmSettings(data);
  });

export const assignCaseToPatient = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(z.object({ id: z.string().min(1).max(80), contactId: z.string().min(1).max(80) }))
  .handler(async ({ data, context }) => {
    const { assignPatient } = await import("../cases/engine.server");
    await assignPatient(data.id, data.contactId, actorOf(context.user));
    return { ok: true };
  });

export const addPatientRecommendation = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(
    z.object({
      contactId: z.string().min(1).max(80),
      body: z.string().min(1).max(2000),
      doctor: z.string().max(120).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { addRecommendation } = await import("../cases/engine.server");
    await addRecommendation(data, actorOf(context.user));
    return { ok: true };
  });

export const removePatientRecommendation = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(ID)
  .handler(async ({ data }) => {
    const { deleteRecommendation } = await import("../cases/engine.server");
    await deleteRecommendation(data.id);
    return { ok: true };
  });

export const getCaseSettingsFn = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .handler(async () => {
    const { getCaseSettings } = await import("../cases/engine.server");
    return getCaseSettings();
  });

/** Doctors and how they are reached — administrator only, like the settings. */
export const getDoctorContacts = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    if (context.user.role !== "admin") return [];
    const { doctorContactList } = await import("../cases/views.server");
    return doctorContactList();
  });

/** Doctors a case may be forwarded to — names only. */
export const getCaseDoctors = createServerFn({ method: "GET" })
  .middleware([allowReporter])
  .handler(async () => {
    const { getDb } = await import("../db/client.server");
    const { doctorContacts } = await import("../db/schema");
    const { eq } = await import("drizzle-orm");
    const rows = await getDb()
      .select({ id: doctorContacts.id, name: doctorContacts.doctorName })
      .from(doctorContacts)
      .where(eq(doctorContacts.active, 1));
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  });

export const saveCaseSettingsFn = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(
    z
      .object({
        enabled: z.boolean(),
        autoAnswerTopics: z.array(z.enum(AUTO_TOPICS)),
        simpleMaxChars: z.number().int().min(40).max(2000),
        staffMinutes: z.number().int().min(1).max(1440),
        doctorMinutes: z.number().int().min(5).max(10080),
        followUpMinutes: z.number().int().min(1).max(1440),
        minRoutingConfidence: z.number().min(0).max(1),
        skipHandshakeAboveConfidence: z.number().min(0).max(1).nullable(),
        medicalViaEncryptedEmail: z.boolean(),
        showVisitDateToDoctor: z.boolean(),
        promiseHours: z.number().int().min(1).max(72),
        autoCloseHours: z.number().int().min(1).max(720),
        maxAgentChars: z.number().int().min(70).max(1000),
        emergencyNumber: z.string().regex(/^(\d{2,6})?$/),
      })
      .partial(),
  )
  .handler(async ({ data, context }) => {
    if (context.user.role !== "admin")
      throw new Error(t("Ustawienia spraw zmienia administrator."));
    const { saveCaseSettings } = await import("../cases/engine.server");
    return saveCaseSettings(data);
  });

export const saveDoctorContactFn = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(
    z.object({
      doctorName: z.string().min(1).max(120),
      phone: z.string().max(40),
      email: z.string().max(200),
      preferredChannel: z.enum(["sms", "email"]),
      smsEnabled: z.boolean(),
      active: z.boolean(),
      substituteId: z.string().max(80).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    if (context.user.role !== "admin")
      throw new Error(t("Kontakty lekarzy zmienia administrator."));
    const { saveDoctorContact } = await import("../cases/engine.server");
    await saveDoctorContact(data);
    return { ok: true };
  });
