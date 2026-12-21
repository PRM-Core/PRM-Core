/**
 * What a visitor of the public demo (role `demo`) may call — decided per
 * server function, on the server, by the same two gates every function
 * already carries (`requireUser`, `allowReporter` in `require-user.ts`).
 *
 * **Closed by default, per file.** A visitor may call a function only when
 * its file is listed in `VISITOR_OPEN_FILES` and the function itself is not
 * in `VISITOR_CLOSED_FNS`. A file added in a later release is closed to
 * visitors until somebody lists it here — and `visitor-policy.test.ts` fails
 * until every file with server functions is in one of the two lists, so the
 * decision cannot be forgotten, only made.
 *
 * Visitors share one demo, so what stays closed is:
 * - **accounts and security**: users and roles, passwords, second factors,
 *   integration keys and credentials, the audit trail;
 * - **anyone's personal data**: the demo leads, the contact export;
 * - **what outlives the nightly reset**: the installation's configuration
 *   (statuses, contact fields, consent wording, custom reports, tracking
 *   domains, pop-up settings, media, feeds, treatment plans, senders, send
 *   window) — one visitor's change would stay for every visitor after;
 * - **what one visitor could use to spoil the demo for the rest, or to put
 *   real data on a public server**: deleting contacts in bulk, bulk imports,
 *   uploading files, pausing the booking intake.
 *
 * Everything else — contacts, segments, automations, campaigns, the inbox,
 * reports, Design Studio, PRM_Agent — is open: it is what the demo is for,
 * and the reset brings it back every night.
 */

/** Files (by name) whose server functions visitors may call — minus `VISITOR_CLOSED_FNS`. */
export const VISITOR_OPEN_FILES: readonly string[] = [
  "agent.functions.ts",
  "ai.functions.ts",
  "automation.functions.ts",
  "booking-pause.functions.ts",
  "brand.functions.ts",
  "cases.functions.ts",
  "campaigns.functions.ts",
  "consent.functions.ts",
  "contact-agent.functions.ts",
  "contact-fields.functions.ts",
  "contact-stats.functions.ts",
  "contacts.functions.ts",
  "content-items.functions.ts",
  "copilot.functions.ts",
  "creative.functions.ts",
  "custom-reports.functions.ts",
  "dashboard.functions.ts",
  "demo.functions.ts",
  "doctors.functions.ts",
  "documents.functions.ts",
  "email-senders.functions.ts",
  "email.functions.ts",
  "engine.functions.ts",
  "example.functions.ts",
  "feeds.functions.ts",
  "funnels.functions.ts",
  "inbox.functions.ts",
  "knowledge.functions.ts",
  "locale.functions.ts",
  "media.functions.ts",
  "notes.functions.ts",
  "phone-contacts.functions.ts",
  "popup.functions.ts",
  "reports.functions.ts",
  "roles.functions.ts",
  "segments.functions.ts",
  "slots.functions.ts",
  "sms.functions.ts",
  "statuses.functions.ts",
  "tracking.functions.ts",
  "treatment-plans.functions.ts",
  "updates.functions.ts",
  "visits.functions.ts",
];

/** Files closed to visitors as a whole, each with the reason. */
export const VISITOR_CLOSED_FILES: Record<string, string> = {
  "audit.functions.ts": "The audit trail names people and what they did.",
  "auth.functions.ts":
    "Users, roles, passwords and phone numbers for the second factor — account and security settings.",
  "authenticator.functions.ts": "Second-factor (authenticator app) settings — security.",
  "canva.functions.ts": "An integration account: connecting it stores credentials.",
  "credentials.functions.ts": "Integration keys and credentials, and MCP access tokens.",
  "docplanner.functions.ts": "Integration status and configuration.",
  "leads-webhook.functions.ts": "The lead webhook's address and secret — a credential.",
  "meta.functions.ts": "An integration account: connecting it stores page tokens.",
  "webhooks.functions.ts": "Outgoing webhook receivers and their signing secrets.",
};

/** Single functions closed to visitors inside otherwise open files, each with the reason. */
export const VISITOR_CLOSED_FNS: Record<string, string> = {
  // personal data out of the server
  getContactsForExport: "The contact export.",
  listDemoLeads: "The demo leads — prospective clients' real details.",
  exportDemoLeadsCsv: "The demo leads — prospective clients' real details.",
  // integration secrets and status
  rotateInboundEmailWebhookSecret: "Rotates an integration secret.",
  getBookingSystemStatus: "Integration status and configuration.",
  runBookingSyncNow: "Calls the booking system integration.",
  enrichContact: "Calls the booking system integration.",
  linkContactWithSystem: "Calls the booking system integration.",
  verifyInstallation: "Fetches an arbitrary address from the server.",
  // spoiling the shared demo, or real data onto a public server
  deleteContacts: "Deleting contacts in bulk would empty the shared demo for every visitor.",
  createContacts: "Bulk import — real patient lists must not land on a public demo.",
  createPhoneContacts: "Bulk import — real patient lists must not land on a public demo.",
  uploadContactDocument: "File upload to a public server.",
  removeContactDocument: "Removes a file other visitors see.",
  uploadMedia: "File upload to a public server.",
  removeMediaFile: "Media survive the nightly reset.",
  previewFeedFile: "File upload to a public server (feed import).",
  importFeedSheet: "Feeds survive the nightly reset.",
  removeFeed: "Feeds survive the nightly reset.",
  changeFeedKeyColumn: "Feeds survive the nightly reset.",
  setBookingPause: "Pausing the booking intake would stop the demo for every visitor.",
  replayParked: "Booking intake control, shared by every visitor.",
  discardParked: "Booking intake control, shared by every visitor.",
  // configuration that survives the nightly reset
  saveBrandDefaults: "Installation setting — survives the nightly reset.",
  saveConsentWording: "Consent wording survives the nightly reset.",
  addConsentDef: "Consent definitions survive the nightly reset.",
  removeConsentDef: "Consent definitions survive the nightly reset.",
  addContactField: "Contact fields survive the nightly reset.",
  updateContactField: "Contact fields survive the nightly reset.",
  removeContactField: "Contact fields survive the nightly reset.",
  reorderContactField: "Contact fields survive the nightly reset.",
  saveCustomReport: "Custom reports survive the nightly reset.",
  deleteCustomReport: "Custom reports survive the nightly reset.",
  duplicateCustomReport: "Custom reports survive the nightly reset.",
  addEmailSender: "Sender settings, shared by every visitor.",
  removeEmailSender: "Sender settings, shared by every visitor.",
  makeDefaultEmailSender: "Sender settings, shared by every visitor.",
  saveEmailSettings: "Sender settings, shared by every visitor.",
  createSmsSender: "Sender settings, shared by every visitor.",
  removeSmsSender: "Sender settings, shared by every visitor.",
  makeSmsSenderDefault: "Sender settings, shared by every visitor.",
  saveSendWindow: "Engine settings survive the nightly reset.",
  saveSlotQueueSettings: "The earlier-slot queue's settings, shared by every visitor.",
  saveCaseSettingsFn: "The cases' settings, shared by every visitor.",
  saveVisitConfirmSettings: "Visit confirmation settings, shared by every visitor.",
  saveDoctorContactFn: "Doctors' contacts — configuration, shared by every visitor.",
  getDoctorContacts: "Doctors' phone numbers and addresses — configuration, not demo data.",
  saveDailyCallLimitFn: "The model budget is the operator's decision.",
  saveUnitPricesFn: "Installation setting — survives the nightly reset.",
  activatePopup: "Pop-up settings survive the nightly reset.",
  deactivatePopup: "Pop-up settings survive the nightly reset.",
  reorderPopups: "Pop-up settings survive the nightly reset.",
  addStatus: "Contact statuses survive the nightly reset.",
  updateStatus: "Contact statuses survive the nightly reset.",
  removeStatus: "Contact statuses survive the nightly reset.",
  saveTrackingDomains: "Tracking domains survive the nightly reset.",
  saveTreatmentPlan: "Treatment plans survive the nightly reset.",
  removeTreatmentPlan: "Treatment plans survive the nightly reset.",
  dismissUpdateNotice: "Update notices are the operator's.",
};

/**
 * Names that sound like a door a visitor must not open. A function in an
 * open file whose name matches must be in `VISITOR_CLOSED_FNS` or in
 * `VISITOR_REVIEWED_FNS` — the test enforces it, so a new `exportSomething`
 * cannot slip into an open file unnoticed.
 */
export const SENSITIVE_NAME =
  /export|credential|secret|token|password|totp|audit|backup|role|user|lead|upload|import|delete|remove|setting/i;

/** Sensitive-sounding functions in open files that were looked at and are fine for visitors. */
export const VISITOR_REVIEWED_FNS: Record<string, string> = {
  deleteAutomation: "Automations are demo data, reset nightly.",
  deleteFunnel: "Funnels are demo data, reset nightly.",
  deleteKnowledge: "Knowledge entries are demo data, reset nightly.",
  deleteNote: "Notes are demo data, reset nightly.",
  removeSegment: "Segments are demo data, reset nightly.",
  getSegmentDeletionImpact: "Read-only: what removing a segment would affect.",
  removeCopilotConversation: "The visitor's own conversation with the assistant.",
  moveContentItem: "Design Studio items are demo data, reset nightly.",
  importLocalContentItems: "Moves the visitor's own browser drafts into Design Studio.",
  getAiSettings: "Read-only: which model mode and limits are in force.",
  getEmailSettings: "Read-only: the demo's sender name and address.",
  getSlotQueueSettings: "Read-only: the earlier-slot queue's thresholds and hours.",
  getCaseSettingsFn: "Read-only: the cases' deadlines and which topics the agent answers.",
  getVisitConfirmSettings: "Read-only: when visits are confirmed and in which hours.",
  removePatientRecommendation: "A recommendation entered in the demo is demo data, reset nightly.",
  getMarketingView: "Read-only report.",
  getFinanceView: "Read-only report.",
  unassignTreatmentPlan: "A patient's plan assignment is demo data, reset nightly.",
  getContactFunnelProgress: "Read-only.",
  listInboxAssignees: "Names of accounts; visitor accounts carry synthetic names only.",
  getMediaFiles: "Read-only.",
  getDemoStatus: "Read-only: whether this is a demo and when it resets.",
  getDemoOutbox: "Read-only: what the demo would have sent — synthetic recipients only.",
  getDemoEntry: "Public anyway: the entry form's configuration.",
  submitDemoLead: "Public anyway: the entry form itself.",
};

/** The file name of a server function's module, from `serverFnMeta.filename` (any separator, any prefix). */
export function fileNameOf(path: string): string {
  const parts = path.split(/[\\/]/);
  return (parts[parts.length - 1] ?? "").replace(/\?.*$/, "");
}

/**
 * May a visitor call this server function? Unknown metadata is a "no": a
 * function the gate cannot identify is not one it can vouch for.
 */
export function visitorMayCall(meta: { name?: string; filename?: string } | undefined): boolean {
  if (!meta?.name || !meta.filename) return false;
  const file = fileNameOf(meta.filename);
  if (!VISITOR_OPEN_FILES.includes(file)) return false;
  return !(meta.name in VISITOR_CLOSED_FNS);
}
