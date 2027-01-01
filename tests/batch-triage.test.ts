import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { renderBatchMarkdown, renderBatchSarif, verifyReportsBatch } from "../src/batch.js";

const tmpDirs: string[] = [];

afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Batch triage mode", () => {
  it("indexes once, ranks highest-contradiction reports first, and renders Markdown & combined SARIF", () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-batch-repo-"));
    const reportsDir = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-batch-rep-"));
    tmpDirs.push(repo, reportsDir);

    fs.mkdirSync(path.join(repo, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(repo, "src", "upload.ts"),
      "export function extractSafe(p: string) { return p; }\n",
    );
    fs.writeFileSync(
      path.join(repo, "package-lock.json"),
      JSON.stringify({ lockfileVersion: 3, packages: { "node_modules/tar": { version: "7.4.3" } } }),
    );

    fs.mkdirSync(path.join(reportsDir, "sub"), { recursive: true });
    fs.writeFileSync(
      path.join(reportsDir, "a_valid.md"),
      "In `src/upload.ts:1`, `extractSafe()` runs with `tar@7.4.3`.",
    );
    fs.writeFileSync(
      path.join(reportsDir, "sub", "b_slop.md"),
      "In `src/ghost.ts:9`, `fakeFn()` crashes under `tar@6.1.0`.",
    );

    const batch = verifyReportsBatch({ repoPath: repo, reportsDir });
    expect(batch.totalReports).toBe(2);
    expect(batch.reportsWithContradictions).toBe(1);
    expect(batch.totalContradictions).toBe(3);
    expect(batch.reports[0]!.reportSource).toBe("sub/b_slop.md");
    expect(batch.reports[1]!.reportSource).toBe("a_valid.md");

    const md = renderBatchMarkdown(batch);
    expect(md).toContain("Batch Triage Summary (2 report(s))");
    expect(md).toContain("sub/b_slop.md");
    expect(md).toContain("a_valid.md");

    const sarif = renderBatchSarif(batch) as { runs: Array<{ results: unknown[] }> };
    expect(sarif.runs[0]!.results.length).toBeGreaterThanOrEqual(3);
  });
});
