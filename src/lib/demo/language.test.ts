/**
 * The demo's data follows the installation's language.
 *
 * The rest of the demo's tests run in Polish (the test preload). This one
 * resets an English demo in a process of its own (`language-check.ts`) and
 * checks that a visitor reads no Polish in the clinic's templates,
 * automations, segments, campaigns, services, knowledge base or messages —
 * and that every segment still finds its people, so no English name has come
 * apart from the English data it matches.
 */
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("an English demo: English data, and every segment has members", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prm-demo-en-"));
  const env = {
    ...process.env,
    DATABASE_URL: `file:${path.join(dir, "test.db")}`,
    MIGRATIONS_DIR: "./src/lib/db/migrations",
    PRM_LOCALE: "en",
    PRM_DEMO: "1",
    PRM_AI_MODE: "off",
  };
  const migrate = spawnSync(process.execPath, ["scripts/migrate.mjs"], { env, encoding: "utf8" });
  expect(migrate.status).toBe(0);
  const run = spawnSync(process.execPath, ["src/lib/demo/language-check.ts"], {
    env,
    encoding: "utf8",
    timeout: 240_000,
  });
  if (run.status !== 0) throw new Error(run.stderr || run.stdout);
  const last = run.stdout.trim().split("\n").pop() ?? "{}";
  const result = JSON.parse(last) as {
    offending: string[];
    emptySegments: string[];
    rows: Record<string, number>;
  };
  // Nothing checked is no proof: every table the check reads has rows.
  for (const [table, n] of Object.entries(result.rows))
    expect({ table, n: n > 0 }).toEqual({ table, n: true });
  expect(result.offending).toEqual([]);
  expect(result.emptySegments).toEqual([]);
}, 300_000);
