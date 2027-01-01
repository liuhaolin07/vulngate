import fs from "node:fs";
import path from "node:path";
import type { ClaimResult, VerificationReport, VerificationSummary } from "./types.js";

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

function recomputeSummary(results: ClaimResult[]): VerificationSummary {
  let verified = 0;
  let contradicted = 0;
  let warnings = 0;
  let unverified = 0;

  for (const r of results) {
    if (r.status === "verified") verified++;
    else if (r.status === "contradicted") contradicted++;
    else if (r.status === "warning") warnings++;
    else unverified++;
  }
  const factChecked = verified + contradicted;
  const contradictionRatio = factChecked > 0 ? Number((contradicted / factChecked).toFixed(3)) : 0;

  let triageHint: VerificationSummary["triageHint"] = "looks_grounded";
  if (results.length === 0) triageHint = "no_checkable_claims";
  else if (contradicted >= 2 || (factChecked >= 2 && contradictionRatio >= 0.5)) {
    triageHint = "high_contradiction_rate";
  } else if (contradicted >= 1 || warnings >= 1) {
    triageHint = "needs_clarification";
  }

  return {
    totalClaims: results.length,
    verified,
    contradicted,
    warnings,
    unverified,
    contradictionRatio,
    triageHint,
  };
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
      const depName = r.claim.split("@")[0]?.toLowerCase() ?? "";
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
    summary: recomputeSummary(filtered),
  };
}
