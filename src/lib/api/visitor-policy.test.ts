/**
 * The public demo's visitor policy, checked against the source — the same
 * way `auth-by-construction.test.ts` checks the sign-in gates:
 *
 * - every file with server functions is classified, open or closed to
 *   visitors, so a new file cannot be open by omission;
 * - in open files, every function whose name sounds sensitive (export,
 *   secret, user, upload…) was looked at: it is closed, or reviewed;
 * - the lists name functions that exist;
 * - what the task closes stays closed: users and roles, integration keys,
 *   security settings, the audit trail, the contact export, the demo leads.
 */
import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import {
  SENSITIVE_NAME,
  VISITOR_CLOSED_FILES,
  VISITOR_CLOSED_FNS,
  VISITOR_OPEN_FILES,
  VISITOR_REVIEWED_FNS,
  fileNameOf,
  visitorMayCall,
} from "./visitor-policy";
import { PUBLIC_SERVER_FNS } from "./public-server-fns";

const API = import.meta.dir;

function serverFnsByFile(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        const text = fs.readFileSync(full, "utf8");
        const names = [...text.matchAll(/(?:export\s+)?const\s+(\w+)\s*=\s*createServerFn\(/g)].map(
          (m) => m[1],
        );
        if (names.length > 0) out.set(entry.name, [...(out.get(entry.name) ?? []), ...names]);
      }
    }
  };
  walk(path.join(API, "..", ".."));
  return out;
}

const byFile = serverFnsByFile();
const all = [...byFile.values()].flat();

describe("visitor policy — by construction", () => {
  test("every file with server functions is classified, open or closed", () => {
    const unclassified = [...byFile.keys()].filter(
      (f) => !VISITOR_OPEN_FILES.includes(f) && !(f in VISITOR_CLOSED_FILES),
    );
    expect(unclassified).toEqual([]);
    const both = VISITOR_OPEN_FILES.filter((f) => f in VISITOR_CLOSED_FILES);
    expect(both).toEqual([]);
  });

  test("the lists are not stale", () => {
    const files = new Set(byFile.keys());
    expect(VISITOR_OPEN_FILES.filter((f) => !files.has(f))).toEqual([]);
    expect(Object.keys(VISITOR_CLOSED_FILES).filter((f) => !files.has(f))).toEqual([]);
    const names = new Set(all);
    expect(Object.keys(VISITOR_CLOSED_FNS).filter((n) => !names.has(n))).toEqual([]);
    expect(Object.keys(VISITOR_REVIEWED_FNS).filter((n) => !names.has(n))).toEqual([]);
  });

  test("a sensitive-sounding function in an open file was looked at", () => {
    const unreviewed: string[] = [];
    for (const file of VISITOR_OPEN_FILES)
      for (const name of byFile.get(file) ?? [])
        if (
          SENSITIVE_NAME.test(name) &&
          !(name in VISITOR_CLOSED_FNS) &&
          !(name in VISITOR_REVIEWED_FNS) &&
          !(name in PUBLIC_SERVER_FNS)
        )
          unreviewed.push(`${file}: ${name}`);
    expect(unreviewed).toEqual([]);
  });

  test("server function names are unique, so a name decides for one function", () => {
    const seen = new Set<string>();
    const twice = all.filter((n) => (seen.has(n) ? true : (seen.add(n), false)));
    expect(twice).toEqual([]);
  });
});

describe("visitor policy — decisions", () => {
  const at = (name: string, file: string) =>
    visitorMayCall({ name, filename: `src/lib/api/${file}` });

  test("closed: users, roles, passwords, second factor, integration keys, audit trail", () => {
    for (const [name, file] of [
      ["listUsers", "auth.functions.ts"],
      ["addUser", "auth.functions.ts"],
      ["changePassword", "auth.functions.ts"],
      ["adminResetPassword", "auth.functions.ts"],
      ["startTotpSetup", "authenticator.functions.ts"],
      ["getCredentialsPanel", "credentials.functions.ts"],
      ["saveIntegrationCredentials", "credentials.functions.ts"],
      ["generateMcpAccessToken", "credentials.functions.ts"],
      ["getAuditLog", "audit.functions.ts"],
      ["regenerateWebhookSecret", "leads-webhook.functions.ts"],
      ["saveWebhookEndpointFn", "webhooks.functions.ts"],
    ])
      expect({ name, open: at(name, file) }).toEqual({ name, open: false });
  });

  test("closed: the contact export and the demo leads", () => {
    expect(at("getContactsForExport", "contacts.functions.ts")).toBe(false);
    expect(at("listDemoLeads", "demo.functions.ts")).toBe(false);
    expect(at("exportDemoLeadsCsv", "demo.functions.ts")).toBe(false);
  });

  test("open: marketing, engine and PRM_Agent features", () => {
    for (const [name, file] of [
      ["getContactsPage", "contacts.functions.ts"],
      ["getContactById", "contacts.functions.ts"],
      ["saveAutomation", "automation.functions.ts"],
      ["saveSegmentDefinition", "segments.functions.ts"],
      ["scheduleCampaign", "campaigns.functions.ts"],
      ["sendInboxReply", "inbox.functions.ts"],
      ["getAgentRecommendations", "agent.functions.ts"],
      ["getAgentList", "agent.functions.ts"],
      ["getAgentBrief", "agent.functions.ts"],
      ["getPatientSummary", "agent.functions.ts"],
      ["saveContentItems", "content-items.functions.ts"],
      ["getMarketingView", "roles.functions.ts"],
      ["getGoalReports", "engine.functions.ts"],
      ["getDemoOutbox", "demo.functions.ts"],
      ["sendCopilotMessage", "copilot.functions.ts"],
    ])
      expect({ name, open: at(name, file) }).toEqual({ name, open: true });
  });

  test("unknown files and missing metadata are closed", () => {
    expect(at("getSomething", "brand-new.functions.ts")).toBe(false);
    expect(visitorMayCall(undefined)).toBe(false);
    expect(visitorMayCall({ name: "getContactsPage" })).toBe(false);
  });

  test("the file name is read whatever the path looks like", () => {
    expect(fileNameOf("src/lib/api/contacts.functions.ts")).toBe("contacts.functions.ts");
    expect(fileNameOf("/abs/src/lib/api/contacts.functions.ts?tsr-split")).toBe(
      "contacts.functions.ts",
    );
    expect(fileNameOf("C:\\repo\\src\\lib\\api\\audit.functions.ts")).toBe("audit.functions.ts");
  });
});
