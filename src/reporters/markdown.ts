import type { ClaimStatus, VerificationReport } from "../types.js";

const STATUS_ICON: Record<ClaimStatus, string> = {
  verified: "✅",
  contradicted: "❌",
  warning: "⚠️",
  unverified: "ℹ️",
};

const HINT_TEXT: Record<VerificationReport["summary"]["triageHint"], string> = {
  looks_grounded: "All checked factual claims align with the repository at HEAD.",
  needs_clarification: "Some claims could not be confirmed or fall into warning scopes; review details below.",
  high_contradiction_rate:
    "Multiple factual claims contradict the repository at HEAD. Please verify file paths, symbol names, and versions before deep triage.",
  insufficient_evidence:
    "Claims could not be verified with available repository evidence; treat as unconfirmed rather than grounded.",
  no_checkable_claims:
    "No concrete file paths, symbols, code snippets, or package versions were found in the report text.",
};

export function renderMarkdownCard(report: VerificationReport): string {
  const { summary } = report;
  const lines: string[] = [
    "<!-- vulngate-fact-check -->",
    "### 🛡️ VulnGate Objective Fact-Check Ledger",
    "",
    `> **Summary:** ${summary.verified} verified · ${summary.contradicted} contradicted · ${summary.warnings} warnings · ${summary.unverified} unverified`,
    `> ${HINT_TEXT[summary.triageHint]}`,
    "",
  ];

  if (report.results.length > 0) {
    lines.push("| Status | Dimension | Claim | Objective Verification |");
    lines.push("| :---: | --- | --- | --- |");
    for (const r of report.results) {
      const claimEsc = r.claim.replace(/\|/g, "\\|");
      const msgEsc = r.message.replace(/\|/g, "\\|");
      lines.push(`| ${STATUS_ICON[r.status]} \`${r.status}\` | \`${r.dimension}\` | \`${claimEsc}\` | ${msgEsc} |`);
    }
    lines.push("");
  }

  lines.push(
    `<sub>Deterministic verification by <a href="https://github.com/liuhaolin07/vulngate">VulnGate</a> v${report.toolVersion} (zero LLM; indexed ${report.indexedFiles} files, ${report.indexedSymbols} AST symbols, ${report.indexedDependencies} dependencies). Objective facts only — maintainers make final triage decisions.</sub>`,
  );
  return lines.join("\n");
}
