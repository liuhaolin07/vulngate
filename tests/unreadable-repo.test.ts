import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RepoReadError, verifyReport, verifyReportsBatch } from "../src/index.js";
import { handleRpcMessage } from "../src/mcp.js";

const CLI_PATH = path.resolve("dist/cli.js");
const REPORT = "See `src/generated.ts`.\n";

let root: string;
let repo: string;
let reportsDir: string;
let reportPath: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-unreadable-"));
  repo = path.join(root, "repo");
  reportsDir = path.join(root, "reports");
  reportPath = path.join(reportsDir, "audit.md");
  fs.mkdirSync(path.join(repo, "src"), { recursive: true });
  fs.mkdirSync(reportsDir);
  fs.writeFileSync(path.join(repo, "src", "generated.ts"), "export const a = 1;\n");
  fs.writeFileSync(reportPath, REPORT);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

const runCli = (command: string, target: string, ...extra: string[]) =>
  spawnSync(
    process.execPath,
    [
      CLI_PATH,
      command,
      "--repo",
      target,
      ...(command === "verify" ? ["--report", reportPath] : ["--reports-dir", reportsDir]),
      "--format",
      "json",
      ...extra,
    ],
    { encoding: "utf-8" },
  );

/** Lets every folder be read except `blocked`, which works the same on each operating system. */
function blockFolder(blocked: string): void {
  const readdir = fs.readdirSync;
  vi.spyOn(fs, "readdirSync").mockImplementation(((dir: string, options: never) => {
    if (dir === blocked) throw Object.assign(new Error("denied"), { code: "EACCES" });
    return readdir(dir, options);
  }) as typeof fs.readdirSync);
}

describe("Repository that cannot be read (#101)", () => {
  it.each(["verify", "batch"])("%s exits with 2 and no verdicts for a missing folder or a file", (command) => {
    const output = path.join(root, "out.json");
    for (const target of [path.join(root, "missing"), reportPath]) {
      const res = runCli(command, target);
      expect(res.status).toBe(2);
      expect(res.stdout).toBe("");
      expect(res.stderr).toContain(`Repository directory cannot be read: ${target}`);
      expect(res.stderr.trim().split("\n")).toHaveLength(1);

      expect(runCli(command, target, "--output", output).status).toBe(2);
      expect(fs.existsSync(output)).toBe(false);
    }
  });

  it.each(["verify", "batch"])("%s still checks a readable repository without .git", (command) => {
    const res = runCli(command, repo);
    expect(res.status).toBe(0);
    const json = JSON.parse(res.stdout);
    const report = command === "batch" ? json.reports[0] : json;
    expect(report.summary).toMatchObject({ verified: 1, contradicted: 0 });
  });

  it("reports the failed read to library and MCP callers", () => {
    blockFolder(repo);
    const check = () => verifyReport({ repoPath: repo, reportMarkdown: REPORT });
    expect(check).toThrow(RepoReadError);
    expect(check).toThrow(`Repository directory cannot be read: ${repo} (EACCES)`);
    expect(() => verifyReportsBatch({ repoPath: repo, reportsDir })).toThrow(RepoReadError);

    const response = handleRpcMessage({
      id: 1,
      method: "tools/call",
      params: { name: "vulngate_verify_report", arguments: { repo_path: repo, report_markdown: REPORT } },
    });
    expect(response?.result).toMatchObject({ isError: true });
    expect(JSON.stringify(response)).toContain("Repository directory cannot be read");
  });

  it("keeps an empty folder valid and skips only the subfolder that cannot be read", () => {
    const empty = path.join(root, "empty");
    fs.mkdirSync(empty);
    const report = verifyReport({ repoPath: empty, reportMarkdown: REPORT });
    expect(report.indexedFiles).toBe(0);
    expect(report.summary.contradicted).toBe(1);

    fs.mkdirSync(path.join(repo, "locked"));
    blockFolder(path.join(repo, "locked"));
    expect(verifyReport({ repoPath: repo, reportMarkdown: REPORT }).summary.verified).toBe(1);
  });
});
