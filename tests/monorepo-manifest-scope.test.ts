import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { verifyReport } from "../src/engine.js";
import { applyPolicyToReport } from "../src/policy.js";

const dirs: string[] = [];

function makeRepo(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-monorepo-"));
  dirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf-8");
  }
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe("Monorepo manifest-scoped dependency verification (#97)", () => {
  it("verifies matching declarations and flags swapped workspace versions with the named manifest", () => {
    const repo = makeRepo({
      "packages/web/package.json": JSON.stringify({
        name: "web",
        dependencies: { "example-lib": "1.2.3" },
      }),
      "packages/api/package.json": JSON.stringify({
        name: "api",
        dependencies: { "example-lib": "2.3.4" },
      }),
    });

    const webOk = verifyReport({
      repoPath: repo,
      reportMarkdown: "`packages/web/package.json` declares `example-lib@1.2.3`.",
    });
    expect(webOk.results.find((r) => r.dimension === "dependency_version")).toMatchObject({
      status: "verified",
      evidence: { sourceFile: "packages/web/package.json", actualVersion: "1.2.3" },
    });

    const apiOk = verifyReport({
      repoPath: repo,
      reportMarkdown: "`packages/api/package.json` declares `example-lib@2.3.4`.",
    });
    expect(apiOk.results.find((r) => r.dimension === "dependency_version")).toMatchObject({
      status: "verified",
      evidence: { sourceFile: "packages/api/package.json", actualVersion: "2.3.4" },
    });

    const webSwapped = verifyReport({
      repoPath: repo,
      reportMarkdown: "`packages/web/package.json` declares `example-lib@2.3.4`.",
    });
    const webDep = webSwapped.results.find((r) => r.dimension === "dependency_version");
    expect(webDep?.status).toBe("contradicted");
    expect(webDep?.message).toContain("packages/web/package.json");
    expect(webDep?.message).toContain("1.2.3");
    expect(webDep?.evidence).toMatchObject({
      sourceFile: "packages/web/package.json",
      actualVersion: "1.2.3",
    });

    const apiSwapped = verifyReport({
      repoPath: repo,
      reportMarkdown: "`packages/api/package.json` declares `example-lib@1.2.3`.",
    });
    const apiDep = apiSwapped.results.find((r) => r.dimension === "dependency_version");
    expect(apiDep?.status).toBe("contradicted");
    expect(apiDep?.message).toContain("packages/api/package.json");
    expect(apiDep?.message).toContain("2.3.4");
    expect(apiDep?.evidence).toMatchObject({
      sourceFile: "packages/api/package.json",
      actualVersion: "2.3.4",
    });
  });

  it("evaluates both sentences when claiming the same dependency and version for different manifests", () => {
    const repo = makeRepo({
      "packages/web/package.json": JSON.stringify({
        name: "web",
        dependencies: { "example-lib": "1.2.3" },
      }),
      "packages/api/package.json": JSON.stringify({
        name: "api",
        dependencies: { "example-lib": "2.3.4" },
      }),
    });

    const rep = verifyReport({
      repoPath: repo,
      reportMarkdown: [
        "`packages/web/package.json` declares `example-lib@1.2.3`.",
        "`packages/api/package.json` declares `example-lib@1.2.3`.",
      ].join("\n"),
    });
    const deps = rep.results.filter((r) => r.dimension === "dependency_version");
    expect(deps).toHaveLength(2);
    expect(deps.find((d) => d.evidence?.sourceFile === "packages/web/package.json")?.status).toBe("verified");
    expect(deps.find((d) => d.evidence?.sourceFile === "packages/api/package.json")?.status).toBe("contradicted");
  });

  it("scopes same-line multi-manifest clauses and handles unreadable or corrupt manifests without substitution", () => {
    const repo = makeRepo({
      "packages/web/package.json": JSON.stringify({
        name: "web",
        dependencies: { "example-lib": "1.2.3" },
      }),
      "packages/api/package.json": JSON.stringify({
        name: "api",
        dependencies: { "example-lib": "2.3.4" },
      }),
      "packages/broken/package.json": "{ invalid json",
    });

    const sameLine = verifyReport({
      repoPath: repo,
      reportMarkdown:
        "`packages/web/package.json` declares `example-lib@1.2.3`, while `packages/api/package.json` declares `example-lib@1.2.3`.",
    });
    const pair = sameLine.results.filter((r) => r.dimension === "dependency_version");
    expect(pair).toHaveLength(2);
    expect(pair[0]?.status).toBe("verified");
    expect(pair[1]?.status).toBe("contradicted");

    const missing = verifyReport({
      repoPath: repo,
      reportMarkdown: "`packages/missing/package.json` declares `example-lib@2.3.4`.",
    });
    expect(missing.results.find((r) => r.dimension === "dependency_version")).toMatchObject({
      status: "unverified",
      evidence: { declaredIn: "packages/missing/package.json", reason: "manifest_unreadable" },
    });

    const corrupt = verifyReport({
      repoPath: repo,
      reportMarkdown: "`packages/broken/package.json` declares `example-lib@2.3.4`.",
    });
    expect(corrupt.results.find((r) => r.dimension === "dependency_version")).toMatchObject({
      status: "unverified",
      evidence: { declaredIn: "packages/broken/package.json", reason: "manifest_unreadable" },
    });
  });

  it("respects semver ranges per manifest without borrowing sibling exact pins and supports policy ignore with @org paths", () => {
    const repo = makeRepo({
      "packages/@org/web/package.json": JSON.stringify({
        name: "web",
        dependencies: { "example-lib": "^1.2.0" },
      }),
      "packages/@org/api/package.json": JSON.stringify({
        name: "api",
        dependencies: { "example-lib": "1.3.0" },
      }),
    });

    const rep = verifyReport({
      repoPath: repo,
      reportMarkdown: "`packages/@org/web/package.json` declares `example-lib@1.3.0`.",
    });
    const dep = rep.results.find((r) => r.dimension === "dependency_version");
    expect(dep?.status).toBe("unverified");
    expect(dep?.evidence?.sourceFile).toBe("packages/@org/web/package.json");

    const filtered = applyPolicyToReport(rep, { ignoreDependencies: ["example-lib"] });
    expect(filtered.results.some((r) => r.dimension === "dependency_version")).toBe(false);
  });
});
