import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { verifyReportsBatch } from "../src/batch.js";
import { verifyReport } from "../src/engine.js";

const dirs: string[] = [];
const CLI_PATH = path.resolve("dist/cli.js");

function makeFixture(sizeBytes: number, extras: Record<string, string> = {}): {
  repo: string;
  reportsDir: string;
  reportPath: string;
} {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-sizelimit-"));
  const repo = path.join(root, "repo");
  const reportsDir = path.join(root, "reports");
  dirs.push(root);
  fs.mkdirSync(path.join(repo, "src"), { recursive: true });
  fs.mkdirSync(reportsDir, { recursive: true });

  const prefix = Buffer.from("export function formatTone() { return 1; }\n//", "utf-8");
  const body = Buffer.alloc(sizeBytes, "x");
  prefix.copy(body, 0);
  fs.writeFileSync(path.join(repo, "src", "generated.ts"), body);

  for (const [rel, content] of Object.entries(extras)) {
    const abs = path.join(repo, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf-8");
  }

  const reportPath = path.join(reportsDir, "audit.md");
  fs.writeFileSync(reportPath, "In `src/generated.ts`, function `formatTone()` is defined.\n", "utf-8");
  return { repo, reportsDir, reportPath };
}

afterEach(() => {
  while (dirs.length > 0) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe("Oversized file skipped during indexing (#102)", () => {
  it("verifies at 1,500,000 bytes and marks ast_symbol unverified at 1,500,001 bytes in verify and batch", () => {
    const atLimit = makeFixture(1_500_000);
    const md = fs.readFileSync(atLimit.reportPath, "utf-8");
    const okVerify = verifyReport({ repoPath: atLimit.repo, reportMarkdown: md, reportSource: "audit.md" });
    expect(okVerify.results.find((r) => r.dimension === "file_path")?.status).toBe("verified");
    expect(okVerify.results.find((r) => r.dimension === "ast_symbol")?.status).toBe("verified");
    expect(okVerify.summary.contradicted).toBe(0);

    const okBatch = verifyReportsBatch({ repoPath: atLimit.repo, reportsDir: atLimit.reportsDir });
    expect(okBatch.reports[0]!.results.find((r) => r.dimension === "ast_symbol")?.status).toBe("verified");
    expect(okBatch.totalContradictions).toBe(0);

    const overLimit = makeFixture(1_500_001);
    const overVerify = verifyReport({ repoPath: overLimit.repo, reportMarkdown: md, reportSource: "audit.md" });
    expect(overVerify.results.find((r) => r.dimension === "file_path")?.status).toBe("verified");
    expect(overVerify.results.find((r) => r.dimension === "ast_symbol")).toMatchObject({
      status: "unverified",
      evidence: { reason: "size_limit", path: "src/generated.ts" },
    });
    expect(overVerify.summary.contradicted).toBe(0);

    const overBatch = verifyReportsBatch({ repoPath: overLimit.repo, reportsDir: overLimit.reportsDir });
    expect(overBatch.reports[0]!.results.find((r) => r.dimension === "ast_symbol")).toMatchObject({
      status: "unverified",
      evidence: { reason: "size_limit", path: "src/generated.ts" },
    });
    expect(overBatch.totalContradictions).toBe(0);
  });

  it("does not let a same-named symbol in another file verify a skipped file, and still contradicts missing symbols in indexed files", () => {
    const fx = makeFixture(1_500_001, {
      "src/palette.ts": "export function formatTone() { return 2; }\n",
      "src/control.ts": "export function realHelper() { return 3; }\n",
    });

    const skippedReport = verifyReport({
      repoPath: fx.repo,
      reportMarkdown: "In `src/generated.ts`, function `formatTone()` is defined.\n",
    });
    expect(skippedReport.results.find((r) => r.dimension === "ast_symbol")).toMatchObject({
      status: "unverified",
      evidence: { reason: "size_limit", path: "src/generated.ts" },
    });

    const controlReport = verifyReport({
      repoPath: fx.repo,
      reportMarkdown: "In `src/control.ts`, function `missingHelper()` is defined.\n",
    });
    expect(controlReport.results.find((r) => r.dimension === "ast_symbol")?.status).toBe("contradicted");
  });

  it("exits 0 under --fail-on-contradictions for both CLI verify and batch when only skipped evidence is present", () => {
    const fx = makeFixture(1_500_001);
    const vRes = spawnSync(
      process.execPath,
      [CLI_PATH, "verify", "--repo", fx.repo, "--report", fx.reportPath, "--format", "json", "--fail-on-contradictions"],
      { encoding: "utf-8" },
    );
    expect(vRes.status).toBe(0);
    const vJson = JSON.parse(vRes.stdout) as { results: Array<{ dimension: string; status: string; evidence?: Record<string, unknown> }> };
    expect(vJson.results.find((r) => r.dimension === "ast_symbol")).toMatchObject({
      status: "unverified",
      evidence: { reason: "size_limit", path: "src/generated.ts" },
    });

    const bRes = spawnSync(
      process.execPath,
      [CLI_PATH, "batch", "--repo", fx.repo, "--reports-dir", fx.reportsDir, "--format", "json", "--fail-on-contradictions"],
      { encoding: "utf-8" },
    );
    expect(bRes.status).toBe(0);
    const bJson = JSON.parse(bRes.stdout) as { totalContradictions: number; reports: Array<{ results: Array<{ dimension: string; status: string }> }> };
    expect(bJson.totalContradictions).toBe(0);
    expect(bJson.reports[0]!.results.find((r) => r.dimension === "ast_symbol")?.status).toBe("unverified");
  });
});
