/**
 * `FhirScheduleProvider` — the queue's schedule over HL7 FHIR R4, for clinic
 * systems that speak the open standard. **Not connected to anything**: no
 * installation registers it yet, and it must not be advertised as conformant
 * before it has been tested against a real clinic system. It exists so the
 * integration is designed for the standard from the start, and so its calls
 * can be tested against a stand-in server.
 *
 * What it keeps to:
 *  - JSON (`application/fhir+json`), an OAuth 2.0 bearer token on every call
 *    but `/metadata`, which is read without one;
 *  - only what the server's CapabilityStatement offers is switched on — a
 *    server without transactions is treated as read-only (the reception moves
 *    the visit);
 *  - moving a visit is one transaction Bundle, created conditionally on an
 *    idempotency identifier, so a retry cannot book twice;
 *  - 429 and 503 are retried after `Retry-After`;
 *  - an empty search result is an empty list;
 *  - only organisational resources are ever asked for (`ALLOWED_RESOURCES`);
 *  - every read of a patient's data is handed to `audit` as an AuditEvent.
 */
import type { MoveRequest, MoveResult, ScheduleProvider, ScheduleSlot } from "../schedule-provider";
import {
  ALLOWED_RESOURCES,
  bundleResources,
  capabilitiesOf,
  moveBundle,
  retryAfterMs,
  toAuditEvent,
  toFhirAppointment,
  visitFromFhirAppointment,
  type FhirCapabilities,
  type FhirIdentifier,
  type FhirProfiles,
  type FhirRefs,
  type FhirResource,
  type VisitFromFhir,
} from "./mapping";

export interface FhirScheduleConfig {
  /** The server's base address, without a trailing slash. */
  baseUrl: string;
  /** A current OAuth 2.0 access token. */
  token: () => Promise<string>;
  /** The system of the identifiers this product gives to what it creates. */
  identifierSystem: string;
  /**
   * What the clinic system calls the visit and the slot: the appointment's id
   * and the references of the patient, the practitioner and the place.
   */
  resolve: (input: { visitId: string; slot: ScheduleSlot }) => Promise<{
    appointmentId: string;
    title: string;
    durationMin: number | null;
    refs: FhirRefs;
  } | null>;
  profiles?: FhirProfiles;
  fetch?: typeof fetch;
  /** Receives an AuditEvent for every read of a patient's data. */
  audit?: (event: FhirResource) => Promise<void> | void;
  /** How many times a 429/503 is retried. */
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const JSON_TYPE = "application/fhir+json";
const ALLOWED = new Set<string>(ALLOWED_RESOURCES);

export class FhirScheduleProvider implements ScheduleProvider {
  readonly id = "fhir";
  /** False until `connect()` has seen that the server takes transactions and writes appointments. */
  writes = false;
  capabilities: FhirCapabilities | null = null;

  constructor(private readonly config: FhirScheduleConfig) {}

  private now(): number {
    return this.config.now ? this.config.now() : Date.now();
  }

  /** Reads the server's capabilities — without a token — and switches on only what it offers. */
  async connect(): Promise<FhirCapabilities> {
    const doFetch = this.config.fetch ?? fetch;
    const res = await doFetch(`${this.config.baseUrl}/metadata`, {
      headers: { Accept: JSON_TYPE },
    });
    if (!res.ok) throw new Error(`FHIR metadata: HTTP ${res.status}`);
    const caps = capabilitiesOf(await res.json());
    const appointment = caps.interactions.Appointment ?? [];
    this.capabilities = caps;
    this.writes =
      caps.transaction && appointment.includes("create") && appointment.includes("update");
    return caps;
  }

  /** One call with the token; 429/503 are retried after what the server asks for. */
  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const type = path.split(/[/?]/)[0];
    if (type !== "" && !ALLOWED.has(type)) {
      // Outside the organisational scope — never asked for, whatever the caller wants.
      throw new Error(`FHIR resource outside the allowed scope: ${type}`);
    }
    const doFetch = this.config.fetch ?? fetch;
    const sleep = this.config.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
    const retries = this.config.maxRetries ?? 3;
    for (let attempt = 0; ; attempt++) {
      const res = await doFetch(`${this.config.baseUrl}${path ? `/${path}` : ""}`, {
        ...init,
        headers: {
          Accept: JSON_TYPE,
          ...(init.body ? { "Content-Type": JSON_TYPE } : {}),
          Authorization: `Bearer ${await this.config.token()}`,
          ...(init.headers ?? {}),
        },
      });
      if ((res.status !== 429 && res.status !== 503) || attempt >= retries) return res;
      const wait = retryAfterMs(res.headers.get("Retry-After"), this.now());
      await sleep(Math.min(wait ?? 1000 * 2 ** attempt, 60_000));
    }
  }

  private async audited(event: Parameters<typeof toAuditEvent>[0]): Promise<void> {
    if (this.config.audit) await this.config.audit(toAuditEvent(event));
  }

  /** Appointments found by a search — an empty Bundle is an empty list. */
  private async search(query: string, purpose: string): Promise<VisitFromFhir[]> {
    const res = await this.request(`Appointment?${query}`);
    await this.audited({
      at: this.now(),
      agent: "PRM Core",
      entity: `Appointment?${query}`,
      action: "search",
      outcome: res.ok ? "success" : "failure",
      purpose,
    });
    if (!res.ok) throw new Error(`FHIR search: HTTP ${res.status}`);
    return bundleResources(await res.json())
      .map(visitFromFhirAppointment)
      .filter((v): v is VisitFromFhir => v !== null);
  }

  async slotFree(slot: ScheduleSlot): Promise<boolean> {
    const resolved = await this.config.resolve({ visitId: slot.visitId, slot });
    const who = resolved?.refs.practitioner;
    const query = [
      `date=${encodeURIComponent(new Date(slot.startsAt).toISOString())}`,
      "status=booked,arrived,fulfilled,pending",
      ...(who ? [`practitioner=${encodeURIComponent(who)}`] : []),
    ].join("&");
    return (
      (await this.search(query, "earlier-slot queue: is the freed slot still free")).length === 0
    );
  }

  /** The polling fallback when the server has no Subscriptions: visits cancelled since a moment. */
  async cancelledSince(since: number): Promise<VisitFromFhir[]> {
    const query = `status=cancelled&_lastUpdated=ge${encodeURIComponent(new Date(since).toISOString())}`;
    return this.search(query, "earlier-slot queue: cancelled visits");
  }

  /** The Subscription to ask for where the server offers them: told of every cancelled appointment. */
  subscription(endpoint: string): FhirResource {
    const url = this.config.profiles?.Subscription;
    return {
      resourceType: "Subscription",
      ...(url ? { meta: { profile: [url] } } : {}),
      status: "requested",
      reason: "PRM Core: a cancelled visit frees a slot",
      criteria: "Appointment?status=cancelled",
      channel: { type: "rest-hook", endpoint, payload: JSON_TYPE },
    };
  }

  async move(request: MoveRequest): Promise<MoveResult> {
    if (!this.writes) return { ok: false, error: "read_only" };
    const resolved = await this.config.resolve({ visitId: request.visitId, slot: request.slot });
    if (!resolved) return { ok: false, error: "visit_unknown" };

    const identifier: FhirIdentifier = {
      system: this.config.identifierSystem,
      value: `slot-move:${request.idempotencyKey}`,
    };
    const current = await this.request(`Appointment/${resolved.appointmentId}`);
    await this.audited({
      at: this.now(),
      agent: "PRM Core",
      entity: `Appointment/${resolved.appointmentId}`,
      patient: resolved.refs.patient,
      action: "read",
      outcome: current.ok ? "success" : "failure",
      purpose: "earlier-slot queue: moving the visit",
    });
    if (!current.ok) return { ok: false, error: `HTTP ${current.status}` };
    const old = (await current.json()) as FhirResource & { id: string };

    const bundle = moveBundle({
      oldAppointment: { ...old, id: resolved.appointmentId },
      newAppointment: toFhirAppointment(
        {
          identifier,
          title: resolved.title,
          startsAt: request.slot.startsAt,
          durationMin: resolved.durationMin,
          systemStatus: "booked",
          refs: resolved.refs,
        },
        this.config.profiles,
      ),
      identifier,
    });
    // The transaction goes to the base address; an error rolls back both halves.
    const res = await this.request("", { method: "POST", body: JSON.stringify(bundle) });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const created = bundleResources(await res.json()).find(
      (r) => r.resourceType === "Appointment" && r.id !== resolved.appointmentId,
    );
    return {
      ok: true,
      newVisitId: created?.id ?? identifier.value,
      freedVisitId: request.visitId,
    };
  }
}
