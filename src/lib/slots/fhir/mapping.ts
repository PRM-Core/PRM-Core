/**
 * PRM Core's schedule model as HL7 FHIR R4 (4.0.1) resources — the mapping
 * the queue needs to talk to a clinic system through the Ministry of Health's
 * open standard (the CeZ "HIS API", still a working draft at the time of
 * writing). Pure functions: a visit in, a resource out, and back.
 *
 * **This is a mapping, not a declaration of conformance.** Nothing here has
 * been tested against a clinic system, and the canonical addresses of the
 * Polish profiles (PLHOAAppointment and the others) are deliberately not
 * hard-coded: an installation supplies them once the documentation is final
 * (`FhirProfiles`). Until then resources go out without `meta.profile`.
 *
 * Scope on purpose: organisational resources only — no diagnoses, results or
 * medication. See `ALLOWED_RESOURCES`.
 */

/** The only resource types this product asks a clinic system for. */
export const ALLOWED_RESOURCES = [
  "Patient",
  "RelatedPerson",
  "Practitioner",
  "PractitionerRole",
  "HealthcareService",
  "Location",
  "Schedule",
  "Slot",
  "Appointment",
  "Consent",
] as const;
export type AllowedResource = (typeof ALLOWED_RESOURCES)[number];

/** Names of the CeZ profiles this mapping is meant for; their addresses come from the installation. */
export const HIS_API_PROFILE_NAMES = {
  Appointment: "PLHOAAppointment",
  Slot: "PLHOASlot",
  Schedule: "PLHOASchedule",
  Patient: "PLHOAPatient",
  RelatedPerson: "PLHOARelatedPerson",
  Consent: "PLHOAConsent",
  Subscription: "PLHOASubscription",
} as const;

/** Canonical profile addresses, per resource type, when the installation knows them. */
export type FhirProfiles = Partial<Record<keyof typeof HIS_API_PROFILE_NAMES, string>>;

/** A business identifier always travels with its system — a bare number identifies nobody. */
export interface FhirIdentifier {
  system: string;
  value: string;
}

export interface FhirResource {
  resourceType: string;
  id?: string;
  meta?: { profile?: string[] };
  [key: string]: unknown;
}

export interface FhirBundle extends FhirResource {
  resourceType: "Bundle";
  type: string;
  entry?: {
    fullUrl?: string;
    resource?: FhirResource;
    request?: { method: string; url: string; ifNoneExist?: string };
  }[];
}

/** References the clinic system knows the people and places by, e.g. "Patient/123". */
export interface FhirRefs {
  patient: string;
  practitioner?: string;
  healthcareService?: string;
  location?: string;
  schedule?: string;
}

const MIN = 60 * 1000;
/** Length assumed when a visit carries none — FHIR wants an end. */
const DEFAULT_MINUTES = 30;

const instant = (ms: number) => new Date(ms).toISOString();

function withProfile<T extends FhirResource>(
  resource: T,
  profiles: FhirProfiles | undefined,
  key: keyof typeof HIS_API_PROFILE_NAMES,
): T {
  const url = profiles?.[key];
  return url ? { ...resource, meta: { profile: [url] } } : resource;
}

// ── Slot ────────────────────────────────────────────────────────────────────

export function toFhirSlot(
  slot: { startsAt: number; durationMin: number | null; free: boolean },
  refs: Pick<FhirRefs, "schedule">,
  profiles?: FhirProfiles,
): FhirResource {
  return withProfile(
    {
      resourceType: "Slot",
      status: slot.free ? "free" : "busy",
      start: instant(slot.startsAt),
      end: instant(slot.startsAt + (slot.durationMin ?? DEFAULT_MINUTES) * MIN),
      ...(refs.schedule ? { schedule: { reference: refs.schedule } } : {}),
    },
    profiles,
    "Slot",
  );
}

// ── Appointment ─────────────────────────────────────────────────────────────

/** The product's visit state as a FHIR appointment status. */
export function appointmentStatus(systemStatus: string, noShow = false): string {
  if (noShow) return "noshow";
  switch (systemStatus) {
    case "cancelled":
      return "cancelled";
    case "completed":
      return "fulfilled";
    case "waiting":
    case "started":
      return "arrived";
    default:
      return "booked";
  }
}

/** And back: what a FHIR status means for a visit kept here. */
export function systemStatusOf(fhirStatus: string): string {
  switch (fhirStatus) {
    case "cancelled":
    case "entered-in-error":
      return "cancelled";
    case "fulfilled":
      return "completed";
    case "arrived":
    case "checked-in":
      return "waiting";
    case "booked":
    case "pending":
    case "proposed":
    case "waitlist":
    case "noshow":
      // A no-show stays "booked" here: the product derives it from the clock.
      return "booked";
    default:
      return "other";
  }
}

export interface AppointmentInput {
  identifier: FhirIdentifier;
  title: string;
  startsAt: number;
  durationMin: number | null;
  systemStatus: string;
  refs: FhirRefs;
}

export function toFhirAppointment(input: AppointmentInput, profiles?: FhirProfiles): FhirResource {
  const { refs } = input;
  const participant: { actor: { reference: string }; status: string }[] = [
    { actor: { reference: refs.patient }, status: "accepted" },
  ];
  if (refs.practitioner) {
    participant.push({ actor: { reference: refs.practitioner }, status: "accepted" });
  }
  if (refs.healthcareService) {
    participant.push({ actor: { reference: refs.healthcareService }, status: "accepted" });
  }
  if (refs.location) participant.push({ actor: { reference: refs.location }, status: "accepted" });
  return withProfile(
    {
      resourceType: "Appointment",
      identifier: [input.identifier],
      status: appointmentStatus(input.systemStatus),
      description: input.title,
      start: instant(input.startsAt),
      end: instant(input.startsAt + (input.durationMin ?? DEFAULT_MINUTES) * MIN),
      minutesDuration: input.durationMin ?? DEFAULT_MINUTES,
      participant,
    },
    profiles,
    "Appointment",
  );
}

export interface VisitFromFhir {
  appointmentId: string;
  identifiers: FhirIdentifier[];
  title: string;
  startsAt: number | null;
  durationMin: number | null;
  systemStatus: string;
  noShow: boolean;
  patient: string;
  practitioner: string;
  location: string;
}

/** Reads an Appointment; null when it is not one or names no patient. */
export function visitFromFhirAppointment(resource: FhirResource): VisitFromFhir | null {
  if (resource.resourceType !== "Appointment") return null;
  const participants = Array.isArray(resource.participant)
    ? (resource.participant as { actor?: { reference?: string } }[])
    : [];
  const ref = (type: string) =>
    participants.map((p) => p.actor?.reference ?? "").find((r) => r.startsWith(`${type}/`)) ?? "";
  const patient = ref("Patient");
  if (!patient) return null;
  const start = typeof resource.start === "string" ? Date.parse(resource.start) : NaN;
  const end = typeof resource.end === "string" ? Date.parse(resource.end) : NaN;
  const minutes =
    typeof resource.minutesDuration === "number"
      ? resource.minutesDuration
      : Number.isFinite(start) && Number.isFinite(end)
        ? Math.round((end - start) / MIN)
        : null;
  const status = typeof resource.status === "string" ? resource.status : "";
  const identifiers = Array.isArray(resource.identifier)
    ? (resource.identifier as Partial<FhirIdentifier>[]).filter(
        (i): i is FhirIdentifier => typeof i.system === "string" && typeof i.value === "string",
      )
    : [];
  return {
    appointmentId: resource.id ?? "",
    identifiers,
    title: typeof resource.description === "string" ? resource.description : "",
    startsAt: Number.isFinite(start) ? start : null,
    durationMin: minutes,
    systemStatus: systemStatusOf(status),
    noShow: status === "noshow",
    patient,
    practitioner: ref("Practitioner"),
    location: ref("Location"),
  };
}

// ── Consent ─────────────────────────────────────────────────────────────────

export type QueueConsent = "earlier-slot" | "same-day-call";

/** The code system of the two consents — the product's own namespace, not an official one. */
export const CONSENT_CODE_SYSTEM = "urn:prm-core:consent";

/**
 * One Consent resource per consent, tied to the appointment it was given for.
 * A consent about handling a visit — not a marketing one, and stored apart.
 */
export function toFhirConsent(
  input: {
    kind: QueueConsent;
    given: boolean;
    at: number | null;
    patient: string;
    appointment: string;
  },
  profiles?: FhirProfiles,
): FhirResource {
  return withProfile(
    {
      resourceType: "Consent",
      status: input.given ? "active" : "rejected",
      scope: {
        coding: [
          {
            system: "http://terminology.hl7.org/CodeSystem/consentscope",
            code: "patient-privacy",
          },
        ],
      },
      category: [{ coding: [{ system: CONSENT_CODE_SYSTEM, code: input.kind }] }],
      patient: { reference: input.patient },
      ...(input.at !== null ? { dateTime: instant(input.at) } : {}),
      provision: {
        type: input.given ? "permit" : "deny",
        data: [{ meaning: "instance", reference: { reference: input.appointment } }],
      },
    },
    profiles,
    "Consent",
  );
}

// ── moving a visit ──────────────────────────────────────────────────────────

/**
 * Moving a visit as one transaction: the old appointment is cancelled and the
 * new one created together — an error rolls both back. The new appointment is
 * created conditionally on its identifier, so a repeated request cannot book
 * the slot twice.
 */
export function moveBundle(input: {
  oldAppointment: FhirResource & { id: string };
  newAppointment: FhirResource;
  identifier: FhirIdentifier;
}): FhirBundle {
  return {
    resourceType: "Bundle",
    type: "transaction",
    entry: [
      {
        resource: { ...input.oldAppointment, status: "cancelled" },
        request: { method: "PUT", url: `Appointment/${input.oldAppointment.id}` },
      },
      {
        resource: input.newAppointment,
        request: {
          method: "POST",
          url: "Appointment",
          ifNoneExist: `identifier=${encodeURIComponent(
            `${input.identifier.system}|${input.identifier.value}`,
          )}`,
        },
      },
    ],
  };
}

/** The resources of a search result. An empty Bundle is an empty list, not an error. */
export function bundleResources(bundle: unknown): FhirResource[] {
  const b = bundle as Partial<FhirBundle> | null;
  if (!b || b.resourceType !== "Bundle" || !Array.isArray(b.entry)) return [];
  return b.entry.map((e) => e.resource).filter((r): r is FhirResource => !!r);
}

// ── capabilities ────────────────────────────────────────────────────────────

export interface FhirCapabilities {
  fhirVersion: string;
  /** The server takes transaction Bundles — needed to move a visit atomically. */
  transaction: boolean;
  /** Per resource type: which interactions are offered. */
  interactions: Record<string, string[]>;
  /** Subscriptions can be created — otherwise cancellations are polled for. */
  subscription: boolean;
}

/** What a server says it can do (`GET [base]/metadata`). Only that is switched on. */
export function capabilitiesOf(statement: unknown): FhirCapabilities {
  const s = (statement ?? {}) as {
    fhirVersion?: unknown;
    rest?: {
      mode?: string;
      interaction?: { code?: string }[];
      resource?: { type?: string; interaction?: { code?: string }[] }[];
    }[];
  };
  const server = (Array.isArray(s.rest) ? s.rest : []).find((r) => r.mode === "server");
  const interactions: Record<string, string[]> = {};
  for (const r of server?.resource ?? []) {
    if (!r.type) continue;
    interactions[r.type] = (r.interaction ?? []).map((i) => i.code ?? "").filter(Boolean);
  }
  return {
    fhirVersion: typeof s.fhirVersion === "string" ? s.fhirVersion : "",
    transaction: (server?.interaction ?? []).some((i) => i.code === "transaction"),
    interactions,
    subscription: (interactions.Subscription ?? []).includes("create"),
  };
}

// ── audit ───────────────────────────────────────────────────────────────────

/**
 * A read of a patient's data, in the shape of an AuditEvent: who, what, when,
 * and why. Written for every such read through the FHIR layer.
 */
export function toAuditEvent(input: {
  at: number;
  /** Who read: a user's reference or the system's name. */
  agent: string;
  /** What was read, e.g. "Appointment/123". */
  entity: string;
  patient?: string;
  /** The interaction: "read", "search", "create", "update". */
  action: "read" | "search" | "create" | "update";
  outcome: "success" | "failure";
  purpose: string;
}): FhirResource {
  const code = { read: "R", search: "E", create: "C", update: "U" }[input.action];
  return {
    resourceType: "AuditEvent",
    type: {
      system: "http://terminology.hl7.org/CodeSystem/audit-event-type",
      code: "rest",
    },
    subtype: [{ system: "http://hl7.org/fhir/restful-interaction", code: input.action }],
    action: code,
    recorded: instant(input.at),
    outcome: input.outcome === "success" ? "0" : "8",
    purposeOfEvent: [{ text: input.purpose }],
    agent: [{ who: { display: input.agent }, requestor: true }],
    source: { observer: { display: "PRM Core" } },
    entity: [
      { what: { reference: input.entity } },
      ...(input.patient ? [{ what: { reference: input.patient }, role: { code: "1" } }] : []),
    ],
  };
}

/** How long a 429/503 asks to wait: seconds or an HTTP date. Null when it does not say. */
export function retryAfterMs(header: string | null, now: number): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}
