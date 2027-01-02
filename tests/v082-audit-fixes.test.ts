import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { verifyReport } from "../src/engine.js";
import { applyPolicyToReport } from "../src/policy.js";

const dirs: string[] = [];
function makeRepo(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-v082-"));
  dirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf-8");
  }
  return dir;
}

afterEach(() => {
  while (dirs.length) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe("VulnGate v0.8.2 audit P0/P1 fixes", () => {
  it("flags file_symbol_mismatch when symbol is defined in B and absent from claimed file A", () => {
    const repo = makeRepo({
      "src/a.ts": "export function alpha() { return 1; }\n",
      "src/b.ts": "export function betaOnlyHelper() { return 2; }\n",
    });
    const rep = verifyReport({
      repoPath: repo,
      reportMarkdown: "# Bug\nIn `src/a.ts:1`, function `betaOnlyHelper` crashes.\n",
    });
    const sym = rep.results.find((r) => r.dimension === "ast_symbol" && r.claim === "betaOnlyHelper");
    expect(sym?.status).toBe("contradicted");
    expect(sym?.evidence?.mismatch).toBe("file_symbol_mismatch");
  });

  it("returns insufficient_evidence when all claims are unverified", () => {
    const repo = makeRepo({
      "README.md": "hello",
    });
    const rep = verifyReport({
      repoPath: repo,
      reportMarkdown:
        "```ts\nfunction totallyUnlinkedSnippet(input: string) {\n  const out = input.trim().toLowerCase();\n  return out + ':checked';\n}\n```\n",
    });
    expect(rep.results.length).toBeGreaterThan(0);
    expect(rep.results.every((r) => r.status === "unverified")).toBe(true);
    expect(rep.summary.triageHint).toBe("insufficient_evidence");
  });

  it("treats semver-range-compatible claims as unverified instead of contradicted when no lockfile pin exists", () => {
    const repo = makeRepo({
      "package.json": JSON.stringify({ name: "demo", dependencies: { lodash: "^1.2.0" } }),
    });
    const compat = verifyReport({
      repoPath: repo,
      reportMarkdown: "Uses `lodash@1.3.0`.\n",
    });
    const r1 = compat.results.find((r) => r.dimension === "dependency_version");
    expect(r1?.status).toBe("unverified");

    const incompat = verifyReport({
      repoPath: repo,
      reportMarkdown: "Uses `lodash@2.0.0`.\n",
    });
    const r2 = incompat.results.find((r) => r.dimension === "dependency_version");
    expect(r2?.status).toBe("contradicted");
  });

  it("ignores scoped npm packages in policy.ignoreDependencies", () => {
    const repo = makeRepo({
      "package.json": JSON.stringify({ name: "demo", dependencies: { "@scope/pkg": "1.0.0" } }),
    });
    const rep = verifyReport({
      repoPath: repo,
      reportMarkdown: "Uses `@scope/pkg@2.0.0`.\n",
    });
    expect(rep.results.some((r) => r.dimension === "dependency_version")).toBe(true);
    const filtered = applyPolicyToReport(rep, { ignoreDependencies: ["@scope/pkg"] });
    expect(filtered.results.some((r) => r.dimension === "dependency_version")).toBe(false);
  });

  it("catches swapped multi-file symbol bindings (A defines beta, B defines alpha)", () => {
    const repo = makeRepo({
      "src/a.ts": "export function alphaName() { return 1; }\n",
      "src/b.ts": "export function betaName() { return 2; }\n",
    });
    const ok = verifyReport({
      repoPath: repo,
      reportMarkdown: "In `src/a.ts`, function `alphaName` runs, `src/b.ts` defines `betaName`.\n",
    });
    expect(ok.results.filter((r) => r.dimension === "ast_symbol").every((r) => r.status === "verified")).toBe(true);

    const swapped = verifyReport({
      repoPath: repo,
      reportMarkdown: "`src/a.ts` defines `betaName`, `src/b.ts` defines `alphaName`.\n",
    });
    const symResults = swapped.results.filter((r) => r.dimension === "ast_symbol");
    expect(symResults).toHaveLength(2);
    expect(symResults.every((r) => r.status === "contradicted" && r.evidence?.mismatch === "file_symbol_mismatch")).toBe(true);
  });

  it("matches full semver ranges (1.x, ~1, ||, hyphen) via semver library", () => {
    const cases: [string, string, "unverified" | "contradicted"][] = [
      ["1.x", "1.3.0", "unverified"],
      ["~1", "1.3.0", "unverified"],
      ["^1.2.0 || ^2.0.0", "2.1.0", "unverified"],
      ["1.0.0 - 2.0.0", "1.8.0", "unverified"],
      ["1.0.0 - 2.0.0", "2.5.0", "contradicted"],
    ];
    for (const [spec, claimed, expected] of cases) {
      const repo = makeRepo({
        "package.json": JSON.stringify({ name: "demo", dependencies: { lodash: spec } }),
      });
      const rep = verifyReport({ repoPath: repo, reportMarkdown: `Uses \`lodash@${claimed}\`.\n` });
      const dep = rep.results.find((r) => r.dimension === "dependency_version");
      expect(dep?.status, `${spec} vs ${claimed}`).toBe(expected);
    }
  });
});
