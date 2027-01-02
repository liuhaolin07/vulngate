import fs from "node:fs";
import path from "node:path";
import type { ClaimResult, VerificationReport } from "./types.js";
import { summarizeVerificationResults } from "./verifiers/verifiers.js";

export interface VulnGatePolicy {
  failOnRatio?: number;
  ignorePaths?: string[];
  ignoreSymbols?: string[];
  ignoreDependencies?: string[];
  extraOutOfScope?: string[];
}

function globMatch(value: string, pattern: string): boolean {
  const norm = value.replace(/\\/g, "/");
  const escaped = pattern
    .replace(/\\/g, "/")
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "::GLOBSTAR::")
    .replace(/\*/g, "[^/]*")
    .replace(/::GLOBSTAR::/g, ".*");
  return new RegExp(`^${escaped}$`, "i").test(norm);
}

/**
 * Load a `.vulngate.json` policy file.
 */
export function loadPolicy(policyPath: string): VulnGatePolicy {
  const abs = path.resolve(policyPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Policy file not found: ${abs}`);
  }
  const raw = JSON.parse(fs.readFileSync(abs, "utf-8")) as Record<string, unknown>;
  const asStringList = (val: unknown): string[] =>
    Array.isArray(val) ? val.filter((v): v is string => typeof v === "string" && v.trim().length > 0) : [];

  return {
    failOnRatio: typeof raw.failOnRatio === "number" ? raw.failOnRatio : undefined,
    ignorePaths: asStringList(raw.ignorePaths),
    ignoreSymbols: asStringList(raw.ignoreSymbols),
    ignoreDependencies: asStringList(raw.ignoreDependencies),
    extraOutOfScope: asStringList(raw.extraOutOfScope),
  };
}

/**
 * Auto-discover `.vulngate.json` at the repository root.
 */
export function discoverPolicy(repoPath: string): VulnGatePolicy | undefined {
  const candidate = path.join(path.resolve(repoPath), ".vulngate.json");
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return loadPolicy(candidate);
  }
  return undefined;
}

/**
 * Apply declarative policy suppressions and extra out-of-scope rules to a verification report.
 */
export function applyPolicyToReport(report: VerificationReport, policy: VulnGatePolicy): VerificationReport {
  const ignorePaths = policy.ignorePaths ?? [];
  const ignoreSymbols = new Set((policy.ignoreSymbols ?? []).map((s) => s.toLowerCase()));
  const ignoreDeps = new Set((policy.ignoreDependencies ?? []).map((d) => d.toLowerCase()));
  const extraOos = policy.extraOutOfScope ?? [];

  const filtered: ClaimResult[] = [];
  for (const r of report.results) {
    if (r.dimension === "file_path" || r.dimension === "security_scope") {
      const barePath = r.claim.replace(/:\d+(?:-\d+)?$/, "");
      if (ignorePaths.some((p) => globMatch(barePath, p))) continue;
    }
    if (r.dimension === "ast_symbol" && ignoreSymbols.has(r.claim.toLowerCase())) {
      continue;
    }
    if (r.dimension === "dependency_version") {
      const baseClaim = r.claim.replace(/\s+\([^)]+\)$/, "");
      const atIdx = baseClaim.lastIndexOf("@");
      const depName = (atIdx > 0 ? baseClaim.slice(0, atIdx) : baseClaim).toLowerCase();
      if (ignoreDeps.has(depName)) continue;
    }
    filtered.push(r);
  }

  // Append extra out-of-scope warnings for claimed paths matching policy.extraOutOfScope.
  for (const p of report.extracted.filePaths) {
    if (extraOos.some((pat) => globMatch(p, pat))) {
      const already = filtered.some((r) => r.dimension === "security_scope" && r.claim === p);
      if (!already) {
        filtered.push({
          dimension: "security_scope",
          status: "warning",
          claim: p,
          message: `Path \`${p}\` matches an out-of-scope rule declared in .vulngate.json.`,
        });
      }
    }
  }

  return {
    ...report,
    results: filtered,
    summary: summarizeVerificationResults(filtered),
  };
}
