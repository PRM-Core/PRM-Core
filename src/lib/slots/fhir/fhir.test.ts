/**
 * The FHIR layer against a stand-in server: the mapping there and back, the
 * capabilities, the transaction that moves a visit, the retry, the scope and
 * the audit trail. No network — `fetch` is a function in the test.
 */
import { describe, expect, test } from "bun:test";
import {
  ALLOWED_RESOURCES,
  bundleResources,
  capabilitiesOf,
  moveBundle,
  retryAfterMs,
  toFhirAppointment,
  toFhirConsent,
  toFhirSlot,
  visitFromFhirAppointment,
  type FhirResource,
} from "./mapping";
import { FhirScheduleProvider, type FhirScheduleConfig } from "./provider";

const START = Date.parse("2027-01-14T09:30:00Z");
const refs = { patient: "Patient/p1", practitioner: "Practitioner/d1", location: "Location/l1" };
const identifier = { system: "urn:test:prm", value: "visit-1" };

describe("mapping", () => {
  test("a visit becomes an Appointment and reads back the same", () => {
    const resource = toFhirAppointment({
      identifier,
      title: "Konsultacja ortopedyczna",
      startsAt: START,
      durationMin: 20,
      systemStatus: "booked",
      refs,
    });
    expect(resource.resourceType).toBe("Appointment");
    expect(resource.status).toBe("booked");
    expect(resource.start).toBe("2027-01-14T09:30:00.000Z");
    expect(resource.end).toBe("2027-01-14T09:50:00.000Z");
    // No profile address is invented.
    expect(resource.meta).toBeUndefined();

    const back = visitFromFhirAppointment({ ...resource, id: "a1" })!;
    expect(back).toMatchObject({
      appointmentId: "a1",
      title: "Konsultacja ortopedyczna",
      startsAt: START,
      durationMin: 20,
      systemStatus: "booked",
      patient: "Patient/p1",
      practitioner: "Practitioner/d1",
    });
    expect(back.identifiers).toEqual([identifier]);
  });

  test("the profile is named only when the installation supplies its address", () => {
    const resource = toFhirAppointment(
      { identifier, title: "x", startsAt: START, durationMin: null, systemStatus: "booked", refs },
      { Appointment: "https://example.invalid/StructureDefinition/PLHOAAppointment" },
    );
    expect(resource.meta?.profile).toEqual([
      "https://example.invalid/StructureDefinition/PLHOAAppointment",
    ]);
  });

  test("states map both ways; a no-show stays booked here", () => {
    const status = (s: string) =>
      visitFromFhirAppointment({
        resourceType: "Appointment",
        status: s,
        participant: [{ actor: { reference: "Patient/p1" } }],
      })!;
    expect(status("cancelled").systemStatus).toBe("cancelled");
    expect(status("fulfilled").systemStatus).toBe("completed");
    expect(status("noshow").systemStatus).toBe("booked");
    expect(status("noshow").noShow).toBe(true);
    expect(visitFromFhirAppointment({ resourceType: "Appointment", status: "booked" })).toBeNull();
    expect(visitFromFhirAppointment({ resourceType: "Observation" })).toBeNull();
  });

  test("a freed slot is a free Slot", () => {
    const slot = toFhirSlot(
      { startsAt: START, durationMin: null, free: true },
      { schedule: "Schedule/s1" },
    );
    expect(slot).toMatchObject({
      resourceType: "Slot",
      status: "free",
      start: "2027-01-14T09:30:00.000Z",
      end: "2027-01-14T10:00:00.000Z",
      schedule: { reference: "Schedule/s1" },
    });
  });

  test("each consent is its own resource, tied to the visit", () => {
    const consent = toFhirConsent({
      kind: "same-day-call",
      given: true,
      at: START,
      patient: "Patient/p1",
      appointment: "Appointment/a1",
    });
    expect(consent.resourceType).toBe("Consent");
    expect(consent.status).toBe("active");
    expect(consent.patient).toEqual({ reference: "Patient/p1" });
    expect(JSON.stringify(consent)).toContain('"code":"same-day-call"');
    expect(JSON.stringify(consent.provision)).toContain("Appointment/a1");
    const refused = toFhirConsent({
      kind: "earlier-slot",
      given: false,
      at: null,
      patient: "Patient/p1",
      appointment: "Appointment/a1",
    });
    expect(refused.status).toBe("rejected");
  });

  test("moving a visit is one transaction: cancel the old, create the new once", () => {
    const bundle = moveBundle({
      oldAppointment: { resourceType: "Appointment", id: "a1", status: "booked" },
      newAppointment: { resourceType: "Appointment", status: "booked" },
      identifier: { system: "urn:test:prm", value: "slot-move:r1" },
    });
    expect(bundle.type).toBe("transaction");
    expect(bundle.entry!.map((e) => e.request)).toEqual([
      { method: "PUT", url: "Appointment/a1" },
      {
        method: "POST",
        url: "Appointment",
        ifNoneExist: "identifier=urn%3Atest%3Aprm%7Cslot-move%3Ar1",
      },
    ]);
    expect(bundle.entry![0].resource!.status).toBe("cancelled");
  });

  test("an empty search result is an empty list", () => {
    expect(bundleResources({ resourceType: "Bundle", type: "searchset", total: 0 })).toEqual([]);
    expect(bundleResources(null)).toEqual([]);
  });

  test("only what the server declares is switched on", () => {
    const caps = capabilitiesOf({
      fhirVersion: "4.0.1",
      rest: [
        {
          mode: "server",
          interaction: [{ code: "transaction" }],
          resource: [
            { type: "Appointment", interaction: [{ code: "read" }, { code: "create" }] },
            { type: "Subscription", interaction: [{ code: "create" }] },
          ],
        },
      ],
    });
    expect(caps.fhirVersion).toBe("4.0.1");
    expect(caps.transaction).toBe(true);
    expect(caps.subscription).toBe(true);
    expect(caps.interactions.Appointment).toEqual(["read", "create"]);
    expect(capabilitiesOf({}).transaction).toBe(false);
  });

  test("Retry-After: seconds or a date", () => {
    expect(retryAfterMs("5", 0)).toBe(5000);
    expect(retryAfterMs("Thu, 14 Jan 2027 09:30:10 GMT", START)).toBe(10_000);
    expect(retryAfterMs(null, 0)).toBeNull();
  });

  test("the scope is organisational: no clinical resource is on the list", () => {
    for (const clinical of ["Observation", "Condition", "MedicationRequest", "DiagnosticReport"]) {
      expect((ALLOWED_RESOURCES as readonly string[]).includes(clinical)).toBe(false);
    }
  });
});

interface Call {
  url: string;
  method: string;
  auth: string | null;
  body: unknown;
}

function server(handler: (call: Call, n: number) => Response) {
  const calls: Call[] = [];
  const fetchStub = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const call: Call = {
      url: String(input),
      method: init?.method ?? "GET",
      auth: headers.get("Authorization"),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    };
    calls.push(call);
    return handler(call, calls.length);
  }) as unknown as typeof fetch;
  return { calls, fetchStub };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/fhir+json", ...headers },
  });

const METADATA = {
  fhirVersion: "4.0.1",
  rest: [
    {
      mode: "server",
      interaction: [{ code: "transaction" }],
      resource: [
        {
          type: "Appointment",
          interaction: [
            { code: "read" },
            { code: "search-type" },
            { code: "create" },
            { code: "update" },
          ],
        },
      ],
    },
  ],
};

const slot = {
  visitId: "freed",
  doctor: "dr Jan Próbny",
  service: "Ortopeda",
  location: "",
  startsAt: START,
  durationMin: 20,
};

function provider(
  fetchStub: typeof fetch,
  over: Partial<FhirScheduleConfig> = {},
): { p: FhirScheduleProvider; audit: FhirResource[]; slept: number[] } {
  const audit: FhirResource[] = [];
  const slept: number[] = [];
  const p = new FhirScheduleProvider({
    baseUrl: "https://fhir.example.invalid/api",
    token: async () => "test-token",
    identifierSystem: "urn:test:prm",
    resolve: async () => ({ appointmentId: "a1", title: "Konsultacja", durationMin: 20, refs }),
    fetch: fetchStub,
    audit: (e) => void audit.push(e),
    sleep: async (ms) => void slept.push(ms),
    now: () => START,
    ...over,
  });
  return { p, audit, slept };
}

describe("FhirScheduleProvider", () => {
  test("capabilities are read without a token; a server without transactions is read-only", async () => {
    const full = server(() => json(METADATA));
    const { p } = provider(full.fetchStub);
    expect(p.writes).toBe(false);
    await p.connect();
    expect(full.calls[0].url).toBe("https://fhir.example.invalid/api/metadata");
    expect(full.calls[0].auth).toBeNull();
    expect(p.writes).toBe(true);

    const plain = server(() => json({ fhirVersion: "4.0.1", rest: [{ mode: "server" }] }));
    const readOnly = provider(plain.fetchStub).p;
    await readOnly.connect();
    expect(readOnly.writes).toBe(false);
    expect(
      await readOnly.move({
        idempotencyKey: "r1",
        slot,
        visitId: "v1",
        contactId: "c",
        now: START,
      }),
    ).toEqual({
      ok: false,
      error: "read_only",
    });
    // Nothing was asked of the server beyond its capabilities.
    expect(plain.calls.length).toBe(1);
  });

  test("the move is one transaction Bundle with the idempotency identifier", async () => {
    const s = server((call) => {
      if (call.url.endsWith("/metadata")) return json(METADATA);
      if (call.method === "GET")
        return json({ resourceType: "Appointment", id: "a1", status: "booked" });
      return json({
        resourceType: "Bundle",
        type: "transaction-response",
        entry: [
          { resource: { resourceType: "Appointment", id: "a1", status: "cancelled" } },
          { resource: { resourceType: "Appointment", id: "a2", status: "booked" } },
        ],
      });
    });
    const { p, audit } = provider(s.fetchStub);
    await p.connect();
    const result = await p.move({
      idempotencyKey: "r1",
      slot,
      visitId: "v1",
      contactId: "c",
      now: START,
    });
    expect(result).toEqual({ ok: true, newVisitId: "a2", freedVisitId: "v1" });

    const post = s.calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("https://fhir.example.invalid/api");
    expect(post.auth).toBe("Bearer test-token");
    const bundle = post.body as {
      type: string;
      entry: { request: Record<string, string>; resource: FhirResource }[];
    };
    expect(bundle.type).toBe("transaction");
    expect(bundle.entry[0].request).toEqual({ method: "PUT", url: "Appointment/a1" });
    expect(bundle.entry[1].request.ifNoneExist).toBe(
      "identifier=urn%3Atest%3Aprm%7Cslot-move%3Ar1",
    );
    expect(bundle.entry[1].resource.start).toBe("2027-01-14T09:30:00.000Z");
    // Reading the patient's appointment left a trace.
    expect(audit.length).toBe(1);
    expect(audit[0].resourceType).toBe("AuditEvent");
    expect(JSON.stringify(audit[0])).toContain("Patient/p1");
  });

  test("a refused transaction moves nothing", async () => {
    const s = server((call) => {
      if (call.url.endsWith("/metadata")) return json(METADATA);
      if (call.method === "GET")
        return json({ resourceType: "Appointment", id: "a1", status: "booked" });
      return json({ resourceType: "OperationOutcome" }, 409);
    });
    const { p } = provider(s.fetchStub);
    await p.connect();
    expect(
      await p.move({ idempotencyKey: "r1", slot, visitId: "v1", contactId: "c", now: START }),
    ).toEqual({
      ok: false,
      error: "HTTP 409",
    });
  });

  test("503 is retried after Retry-After; an empty Bundle means the slot is free", async () => {
    const s = server((_call, n) =>
      n === 1
        ? json({}, 503, { "Retry-After": "7" })
        : json({ resourceType: "Bundle", type: "searchset", total: 0 }),
    );
    const { p, slept, audit } = provider(s.fetchStub);
    expect(await p.slotFree(slot)).toBe(true);
    expect(slept).toEqual([7000]);
    expect(s.calls.length).toBe(2);
    expect(s.calls[1].url).toContain("/Appointment?date=");
    expect(s.calls[1].url).toContain("practitioner=Practitioner%2Fd1");
    expect(audit.length).toBe(1);
  });

  test("a booked appointment at that hour means the slot is taken", async () => {
    const s = server(() =>
      json({
        resourceType: "Bundle",
        type: "searchset",
        entry: [
          {
            resource: {
              resourceType: "Appointment",
              id: "x",
              status: "booked",
              participant: [{ actor: { reference: "Patient/p9" } }],
            },
          },
        ],
      }),
    );
    expect(await provider(s.fetchStub).p.slotFree(slot)).toBe(false);
  });

  test("the subscription asks to be told of cancelled appointments", () => {
    const { p } = provider(server(() => json({})).fetchStub);
    const sub = p.subscription("https://prm.example.invalid/api/webhooks/fhir");
    expect(sub).toMatchObject({
      resourceType: "Subscription",
      criteria: "Appointment?status=cancelled",
      channel: { type: "rest-hook", payload: "application/fhir+json" },
    });
  });
});
