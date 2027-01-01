import fs from "node:fs";
import path from "node:path";
import { buildRepoIndex, TOOL_VERSION, verifyWithIndex } from "./engine.js";
import { createDefaultLanguageRegistry } from "./languages/registry.js";
import { createDefaultLockfileRegistry } from "./lockfiles/registry.js";
import { renderSarifReport } from "./reporters/sarif.js";
import type { VerificationReport } from "./types.js";

export interface BatchTriageReport {
  toolVersion: string;
  repoPath: string;
  reportsDir: string;
  indexedFiles: number;
  indexedSymbols: number;
  indexedDependencies: number;
  totalReports: number;
  reportsWithContradictions: number;
  totalContradictions: number;
  totalVerified: number;
  reports: VerificationReport[];
}

function collectMarkdownFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (curr: string): void => {
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      const full = path.join(curr, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && /\.(?:md|markdown)$/i.test(entry.name)) {
        out.push(full);
      }
    }
  };
  walk(dir);
  return out.sort();
}

/**
 * Indexes a repository once and deterministically fact-checks all Markdown reports
 * inside `reportsDir`, ranking highest-contradiction reports first for rapid triage.
 */
export function verifyReportsBatch(opts: {
  repoPath: string;
  reportsDir: string;
  securityMdPath?: string;
}): BatchTriageReport {
  const absDir = path.resolve(opts.reportsDir);
  if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
    throw new Error(`Reports directory not found: ${absDir}`);
  }

  const index = buildRepoIndex(
    opts.repoPath,
    createDefaultLanguageRegistry(),
    createDefaultLockfileRegistry(),
    opts.securityMdPath,
  );

  const reportFiles = collectMarkdownFiles(absDir);
  const reports: VerificationReport[] = [];

  for (const filePath of reportFiles) {
    const md = fs.readFileSync(filePath, "utf-8");
    const relLabel = path.relative(absDir, filePath).split(path.sep).join("/");
    reports.push(verifyWithIndex(index, md, relLabel));
  }

  reports.sort((a, b) => {
    if (b.summary.contradicted !== a.summary.contradicted) {
      return b.summary.contradicted - a.summary.contradicted;
    }
    if (b.summary.contradictionRatio !== a.summary.contradictionRatio) {
      return b.summary.contradictionRatio - a.summary.contradictionRatio;
    }
    return a.reportSource.localeCompare(b.reportSource);
  });

  const reportsWithContradictions = reports.filter((r) => r.summary.contradicted > 0).length;
  const totalContradictions = reports.reduce((s, r) => s + r.summary.contradicted, 0);
  const totalVerified = reports.reduce((s, r) => s + r.summary.verified, 0);

  return {
    toolVersion: TOOL_VERSION,
    repoPath: index.repoPath,
    reportsDir: absDir,
    indexedFiles: index.files.size,
    indexedSymbols: index.symbols.length,
    indexedDependencies: index.dependencies.size,
    totalReports: reports.length,
    reportsWithContradictions,
    totalContradictions,
    totalVerified,
    reports,
  };
}

export function renderBatchMarkdown(batch: BatchTriageReport): string {
  const lines = [
    `### 🛡️ VulnGate Batch Triage Summary (${batch.totalReports} report(s))`,
    "",
    `> Indexed once: **${batch.indexedFiles}** files · **${batch.indexedSymbols}** symbols · **${batch.indexedDependencies}** deps | Flagged: **${batch.reportsWithContradictions}/${batch.totalReports}** report(s) with contradictions`,
    "",
    "| Report | Verified | Contradicted | Warnings | Ratio | Hint |",
    "| --- | ---: | ---: | ---: | ---: | --- |",
  ];
  for (const r of batch.reports) {
    lines.push(
      `| \`${r.reportSource}\` | ${r.summary.verified} | ${r.summary.contradicted} | ${r.summary.warnings} | ${(r.summary.contradictionRatio * 100).toFixed(0)}% | \`${r.summary.triageHint}\` |`,
    );
  }
  return lines.join("\n");
}

export function renderBatchTerminal(batch: BatchTriageReport): string {
  const lines = [
    `VulnGate v${batch.toolVersion} — Batch Triage (${batch.totalReports} report(s))`,
    `  Repo    : ${batch.repoPath} (${batch.indexedFiles} files, ${batch.indexedSymbols} symbols, ${batch.indexedDependencies} deps)`,
    `  Flagged : ${batch.reportsWithContradictions}/${batch.totalReports} report(s) with contradictions (${batch.totalContradictions} total)`,
    "",
  ];
  for (const r of batch.reports) {
    lines.push(
      `  - ${r.reportSource}: verified=${r.summary.verified} contradicted=${r.summary.contradicted} warnings=${r.summary.warnings} ratio=${(r.summary.contradictionRatio * 100).toFixed(0)}% [${r.summary.triageHint}]`,
    );
  }
  return lines.join("\n");
}

export function renderBatchSarif(batch: BatchTriageReport): Record<string, unknown> {
  const allRules = new Map<string, Record<string, unknown>>();
  const allResults: Array<Record<string, unknown>> = [];

  for (const r of batch.reports) {
    const sarif = renderSarifReport(r) as {
      runs: Array<{
        tool: { driver: { rules?: Array<Record<string, unknown>> } };
        results: Array<Record<string, unknown>>;
      }>;
    };
    const run = sarif.runs[0];
    if (!run) continue;
    for (const rule of run.tool.driver.rules ?? []) {
      const id = String(rule.id ?? "");
      if (id && !allRules.has(id)) allRules.set(id, rule);
    }
    for (const item of run.results) {
      const id = String(item.ruleId ?? "");
      if (id && !allRules.has(id)) {
        allRules.set(id, { id, shortDescription: { text: `VulnGate check ${id}` } });
      }
      allResults.push(item);
    }
  }

  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "VulnGate",
            version: batch.toolVersion,
            informationUri: "https://github.com/liuhaolin07/vulngate",
            rules: [...allRules.values()],
          },
        },
        results: allResults,
      },
    ],
  };
}
