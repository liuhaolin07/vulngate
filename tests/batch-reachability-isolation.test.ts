import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { verifyReportsBatch } from "../src/batch.js";
import { buildRepoIndex, verifyWithIndex } from "../src/engine.js";
import { createDefaultLanguageRegistry } from "../src/languages/registry.js";
import { createDefaultLockfileRegistry } from "../src/lockfiles/registry.js";

const tmpDirs: string[] = [];

afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

function createFixtureRepo(includeCaller = false): string {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-order-repo-"));
  tmpDirs.push(repo);
  fs.mkdirSync(path.join(repo, "src"), { recursive: true });
  fs.mkdirSync(path.join(repo, "notes"), { recursive: true });
  fs.writeFileSync(path.join(repo, "src", "tone.ts"), "export function formatTone() { return 1; }\n");
  fs.writeFileSync(path.join(repo, "notes", "info.md"), "formatTone\n");
  if (includeCaller) {
    fs.writeFileSync(
      path.join(repo, "src", "caller.ts"),
      "import { formatTone } from './tone.js';\nexport const v = formatTone();\n",
    );
  }
  return repo;
}

describe("Batch reachability isolation (#96)", () => {
  it("produces identical verdicts in isolation and both batch orders without mutating RepoIndex", () => {
    const repo = createFixtureRepo(false);
    const reportsA = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-order-a-"));
    const reportsB = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-order-b-"));
    tmpDirs.push(reportsA, reportsB);

    const noteReport = "See `notes/info.md`.";
    const targetReport = "In `src/tone.ts`, function `formatTone()` is defined.";

    fs.writeFileSync(path.join(reportsA, "0.md"), noteReport);
    fs.writeFileSync(path.join(reportsA, "1.md"), targetReport);
    fs.writeFileSync(path.join(reportsB, "1.md"), targetReport);
    fs.writeFileSync(path.join(reportsB, "2.md"), noteReport);

    const index = buildRepoIndex(
      repo,
      createDefaultLanguageRegistry(),
      createDefaultLockfileRegistry(),
    );
    const keysBefore = [...index.fileContents.keys()].sort();
    expect(keysBefore).not.toContain("notes/info.md");

    const solo = verifyWithIndex(index, targetReport, "1.md");
    verifyWithIndex(index, noteReport, "0.md");
    const afterNote = verifyWithIndex(index, targetReport, "1.md");

    expect([...index.fileContents.keys()].sort()).toEqual(keysBefore);
    expect(afterNote.results).toEqual(solo.results);
    expect(afterNote.summary).toEqual(solo.summary);
    expect(solo.summary.warnings).toBe(1);
    expect(solo.summary.triageHint).toBe("needs_clarification");

    const batchA = verifyReportsBatch({ repoPath: repo, reportsDir: reportsA });
    const batchB = verifyReportsBatch({ repoPath: repo, reportsDir: reportsB });
    const entryA = batchA.reports.find((r) => r.reportSource === "1.md")!;
    const entryB = batchB.reports.find((r) => r.reportSource === "1.md")!;

    expect(entryA.results).toEqual(solo.results);
    expect(entryA.summary).toEqual(solo.summary);
    expect(entryB.results).toEqual(solo.results);
    expect(entryB.summary).toEqual(solo.summary);
  });

  it("ignores Markdown mentions in reachability even within the same report, while still checking lines", () => {
    const repo = createFixtureRepo(false);
    const index = buildRepoIndex(
      repo,
      createDefaultLanguageRegistry(),
      createDefaultLockfileRegistry(),
    );
    const combined = "See `notes/info.md:5`. In `src/tone.ts`, function `formatTone()` is defined.";
    const rep = verifyWithIndex(index, combined, "combined.md");

    expect(index.fileContents.has("notes/info.md")).toBe(false);
    expect(rep.results.some((r) => r.dimension === "reachability" && r.status === "warning")).toBe(true);
    expect(
      rep.results.some(
        (r) =>
          r.dimension === "file_path" &&
          r.status === "contradicted" &&
          r.claim === "notes/info.md:5",
      ),
    ).toBe(true);
  });

  it("still counts real references in another TypeScript source file", () => {
    const repo = createFixtureRepo(true);
    const index = buildRepoIndex(
      repo,
      createDefaultLanguageRegistry(),
      createDefaultLockfileRegistry(),
    );
    const rep = verifyWithIndex(index, "In `src/tone.ts`, function `formatTone()` is defined.", "1.md");

    expect(rep.results.some((r) => r.dimension === "reachability" && r.status === "warning")).toBe(false);
    expect(rep.summary.warnings).toBe(0);
    expect(rep.summary.triageHint).toBe("looks_grounded");
  });
});
