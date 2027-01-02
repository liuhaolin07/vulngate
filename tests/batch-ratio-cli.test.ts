import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { BatchTriageReport } from "../src/batch.js";
import type { VulnGatePolicy } from "../src/policy.js";

const dirs: string[] = [];
const CLI_PATH = path.resolve("dist/cli.js");
const threePaths = "See `src/generated.ts`, `src/blue.ts` and `src/red.ts`.\n";

function fixture(existing: string[], report = threePaths, policy?: VulnGatePolicy) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-batch-ratio-"));
  dirs.push(root);
  const repo = path.join(root, "repo");
  const reportsDir = path.join(root, "reports");
  fs.mkdirSync(path.join(repo, "src"), { recursive: true });
  fs.mkdirSync(reportsDir);
  for (const name of existing) fs.writeFileSync(path.join(repo, "src", name + ".ts"), "export const a = 1;\n");
  fs.writeFileSync(path.join(reportsDir, "audit.md"), report);
  if (policy) fs.writeFileSync(path.join(repo, ".vulngate.json"), JSON.stringify(policy));
  return { repo, reportsDir };
}

function batch(fx: ReturnType<typeof fixture>, threshold?: number) {
  const res = spawnSync(process.execPath, [
    CLI_PATH, "batch", "--repo", fx.repo, "--reports-dir", fx.reportsDir, "--format", "json",
    ...(threshold === undefined ? [] : ["--fail-on-ratio", String(threshold)]),
  ], { encoding: "utf-8", timeout: 15_000 });
  expect(res.error).toBeUndefined();
  const json = JSON.parse(res.stdout) as BatchTriageReport;
  expect(json.totalReports).toBe(1);
  return { status: res.status, summary: json.reports[0]!.summary };
}

afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

// These cases launch a real CLI process, including TypeScript startup on loaded CI.
describe("Batch contradiction ratio exit threshold (#103)", { timeout: 20_000 }, () => {
  it.each(["flag", "policy"] as const)("%s: two of three contradicted is below 0.667, without changing the displayed ratio", (source) => {
    const fx = fixture(["generated"], threePaths, source === "policy" ? { failOnRatio: 0.667 } : undefined);
    const result = batch(fx, source === "flag" ? 0.667 : undefined);
    expect(result.summary).toMatchObject({ contradicted: 2, verified: 1, contradictionRatio: 0.667 });
    expect(result.status).toBe(0);
  });

  it.each(["flag", "policy"] as const)("%s: one of three contradicted is above 0.3333, without changing the displayed ratio", (source) => {
    const fx = fixture(["generated", "red"], threePaths, source === "policy" ? { failOnRatio: 0.3333 } : undefined);
    const result = batch(fx, source === "flag" ? 0.3333 : undefined);
    expect(result.summary).toMatchObject({ contradicted: 1, verified: 2, contradictionRatio: 0.333 });
    expect(result.status).toBe(1);
  });

  it.each([
    [undefined, 1], [0.5, 1], [0.75, 0],
  ])("retains inclusive equality and the CLI override of policy (flag %s)", (threshold, status) => {
    const fx = fixture(["generated"], "See `src/generated.ts` and `src/blue.ts`.\n", { failOnRatio: 0.5 });
    const result = batch(fx, threshold);
    expect(result.summary).toMatchObject({ contradicted: 1, verified: 1, contradictionRatio: 0.5 });
    expect(result.status).toBe(status);
  });

  it.each([[0.1, 0], [0, 1]])("keeps a zero ratio when no claims can be checked (threshold %s)", (threshold, status) => {
    const fx = fixture(["generated"], "This report contains no concrete claims.\n");
    const result = batch(fx, threshold);
    expect(result.summary).toMatchObject({ verified: 0, contradicted: 0, contradictionRatio: 0 });
    expect(result.status).toBe(status);
  });

  it.each([[undefined, 0], [0.65, 1]])("uses post-policy checked counts, excluding warnings and unverified claims (flag %s)", (threshold, status) => {
    const fx = fixture(["generated"], "See `src/generated.ts`, `src/blue.ts`, `src/red.ts` and `src/ignored.ts`. Uses `example-pkg@1.3.0`.\n", {
      failOnRatio: 0.667,
      ignorePaths: ["src/ignored.ts"],
      extraOutOfScope: ["src/generated.ts"],
    });
    fs.writeFileSync(path.join(fx.repo, "package.json"), JSON.stringify({ name: "fictional-demo", dependencies: { "example-pkg": "^1.2.0" } }));
    const result = batch(fx, threshold);
    expect(result.summary).toMatchObject({ totalClaims: 5, verified: 1, contradicted: 2, warnings: 1, unverified: 1, contradictionRatio: 0.667 });
    // Two of three checked claims, not two of five total claims.
    expect(result.status).toBe(status);
  });
});
