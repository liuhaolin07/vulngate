import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildRepoIndex, TOOL_VERSION, verifyWithIndex } from "./engine.js";
import { createDefaultLanguageRegistry } from "./languages/registry.js";
import { createDefaultLockfileRegistry } from "./lockfiles/registry.js";
import { renderTerminalReport } from "./reporters/terminal.js";
import type { VerificationReport } from "./types.js";

export interface DemoResult {
  outDir: string;
  repoDir: string;
  reportsDir: string;
  reports: VerificationReport[];
}

function writeFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf-8");
}

/**
 * Generate a self-contained offline sample repository and 3 vulnerability reports
 * (grounded, hallucinated slop, and insufficient evidence), then verify all 3.
 */
export function runDemo(outDir?: string): DemoResult {
  const baseDir = outDir
    ? path.resolve(outDir)
    : fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-demo-"));
  const repoDir = path.join(baseDir, "sample-repo");
  const reportsDir = path.join(baseDir, "reports");

  // 1. Minimal sample repository
  writeFile(
    path.join(repoDir, "package.json"),
    JSON.stringify(
      {
        name: "acme-demo-service",
        version: "1.4.0",
        dependencies: {
          express: "^4.18.2",
          lodash: "4.17.20",
        },
      },
      null,
      2,
    ),
  );
  writeFile(
    path.join(repoDir, "SECURITY.md"),
    [
      "# Security Policy",
      "",
      "## In Scope",
      "- `src/auth.ts`",
      "- `src/upload.ts`",
      "",
      "## Out of Scope",
      "- `docs/`",
      "",
    ].join("\n"),
  );
  writeFile(
    path.join(repoDir, "src/auth.ts"),
    [
      "import crypto from \"node:crypto\";",
      "",
      "export function verifyToken(token: string, expected: string): boolean {",
      "  const a = Buffer.from(token);",
      "  const b = Buffer.from(expected);",
      "  if (a.length !== b.length) return false;",
      "  return crypto.timingSafeEqual(a, b);",
      "}",
      "",
      "export function hashPassword(password: string, salt: string): string {",
      "  return crypto.scryptSync(password, salt, 64).toString(\"hex\");",
      "}",
      "",
    ].join("\n"),
  );
  writeFile(
    path.join(repoDir, "src/upload.ts"),
    [
      "import path from \"node:path\";",
      "",
      "export function resolveUploadPath(rootDir: string, userFilename: string): string {",
      "  const safe = path.basename(userFilename);",
      "  return path.join(rootDir, safe);",
      "}",
      "",
    ].join("\n"),
  );
  writeFile(
    path.join(repoDir, "src/server.ts"),
    [
      "import { verifyToken } from \"./auth.js\";",
      "import { resolveUploadPath } from \"./upload.js\";",
      "",
      "export function handleUpload(token: string, expected: string, file: string): string {",
      "  if (!verifyToken(token, expected)) throw new Error(\"unauthorized\");",
      "  return resolveUploadPath(\"/var/uploads\", file);",
      "}",
      "",
    ].join("\n"),
  );

  // 2. Three illustrative offline vulnerability reports
  const reportDefs: Array<{ name: string; content: string }> = [
    {
      name: "01_grounded_report.md",
      content: [
        "# Potential timing / input validation note in `src/auth.ts`",
        "",
        "In `src/auth.ts` lines 3-8, `verifyToken()` compares raw byte lengths before calling `timingSafeEqual`.",
        "The project also pins `lodash@4.17.20` in `package.json`.",
        "",
        "```ts",
        "export function verifyToken(token: string, expected: string): boolean {",
        "  const a = Buffer.from(token);",
        "  const b = Buffer.from(expected);",
        "```",
        "",
      ].join("\n"),
    },
    {
      name: "02_hallucinated_slop.md",
      content: [
        "# Critical MFA Bypass in `src/legacy-sso.ts`",
        "",
        "The function `bypassMfaCheck()` defined in `src/auth.ts` allows unauthenticated admin access.",
        "Additionally, the service ships vulnerable `express@3.0.0`.",
        "",
        "```ts",
        "export function bypassMfaCheck(req) {",
        "  return req.headers['x-debug-admin'] === '1';",
        "}",
        "```",
        "",
      ].join("\n"),
    },
    {
      name: "03_insufficient_evidence.md",
      content: [
        "# Possible edge-case issue with `express@4.19.0`",
        "",
        "Our deployment uses `express@4.19.0` (compatible with the declared `^4.18.2` range, with no lockfile committed).",
        "No exact reproduction file or vulnerable function was confirmed yet — maintainer review needed.",
        "",
      ].join("\n"),
    },
  ];

  const langReg = createDefaultLanguageRegistry();
  const lockReg = createDefaultLockfileRegistry();
  const index = buildRepoIndex(repoDir, langReg, lockReg);
  const reports: VerificationReport[] = [];

  for (const r of reportDefs) {
    const rp = path.join(reportsDir, r.name);
    writeFile(rp, r.content);
    reports.push(verifyWithIndex(index, r.content, r.name));
  }

  return { outDir: baseDir, repoDir, reportsDir, reports };
}

export function renderDemoOutput(result: DemoResult): string {
  const lines: string[] = [
    `VulnGate v${TOOL_VERSION} — Offline 30-Second Demo (zero LLM, zero setup)`,
    `  Sample repo : ${result.repoDir}`,
    `  Reports dir : ${result.reportsDir}`,
    "",
    "  Summary:",
  ];

  for (const r of result.reports) {
    lines.push(
      `    - ${r.reportSource.padEnd(29)} -> ${r.summary.triageHint.padEnd(24)} (${r.summary.verified} verified, ${r.summary.contradicted} contradicted, ${r.summary.unverified} unverified)`,
    );
  }

  for (const r of result.reports) {
    lines.push("", "─".repeat(72), renderTerminalReport(r));
  }

  lines.push(
    "",
    "─".repeat(72),
    "Try on your own repo:",
    "  npx vulngate verify --repo . --report incoming_report.md",
    "  npx vulngate batch  --repo . --reports-dir ./incoming_reports --format markdown",
  );
  return lines.join("\n");
}
