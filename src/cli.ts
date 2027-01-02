#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { Command } from "commander";
import { renderBatchMarkdown, renderBatchSarif, renderBatchTerminal, verifyReportsBatch } from "./batch.js";
import { renderDemoOutput, runDemo } from "./demo.js";
import { RepoReadError, TOOL_VERSION, verifyReport } from "./engine.js";
import { serveMcpStdio } from "./mcp.js";
import { applyPolicyToReport, discoverPolicy, loadPolicy } from "./policy.js";
import { renderMarkdownCard } from "./reporters/markdown.js";
import { renderSarifReport } from "./reporters/sarif.js";
import { renderTerminalReport } from "./reporters/terminal.js";

const program = new Command();

/** Runs a check and exits with code 2 when `--repo` cannot be read. */
function withReadableRepo<T>(check: () => T): T {
  try {
    return check();
  } catch (err) {
    if (!(err instanceof RepoReadError)) throw err;
    console.error(`Error: ${err.message}`);
    process.exit(2);
  }
}

program
  .name("vulngate")
  .description("Deterministic fact-checking gate for incoming vulnerability reports (zero LLM).")
  .version(TOOL_VERSION);

program
  .command("verify")
  .description("Verify factual claims in a Markdown vulnerability report against a repository")
  .requiredOption("-r, --report <file>", "Path to the Markdown vulnerability report")
  .option("--repo <dir>", "Path to the target repository", ".")
  .option("--security-md <file>", "Optional custom path to SECURITY.md")
  .option("--policy <file>", "Optional path to .vulngate.json policy file")
  .option("-f, --format <fmt>", "Output format: terminal | markdown | json | sarif", "terminal")
  .option("-o, --output <file>", "Write formatted report to a file")
  .option("--fail-on-contradictions", "Exit with code 1 when factual contradictions are detected", false)
  .action((opts: {
    report: string;
    repo: string;
    securityMd?: string;
    policy?: string;
    format: string;
    output?: string;
    failOnContradictions: boolean;
  }) => {
    const reportPath = path.resolve(opts.report);
    if (!fs.existsSync(reportPath)) {
      console.error(`Error: report file not found: ${reportPath}`);
      process.exit(2);
    }
    const reportMarkdown = fs.readFileSync(reportPath, "utf-8");
    const policy = opts.policy ? loadPolicy(opts.policy) : discoverPolicy(opts.repo);
    let result = withReadableRepo(() =>
      verifyReport({
        repoPath: opts.repo,
        reportMarkdown,
        reportSource: path.basename(reportPath),
        securityMdPath: opts.securityMd,
      }),
    );
    if (policy) {
      result = applyPolicyToReport(result, policy);
    }

    let rendered: string;
    switch (opts.format.toLowerCase()) {
      case "markdown":
      case "md":
        rendered = renderMarkdownCard(result);
        break;
      case "json":
        rendered = JSON.stringify(result, null, 2);
        break;
      case "sarif":
        rendered = JSON.stringify(renderSarifReport(result), null, 2);
        break;
      default:
        rendered = renderTerminalReport(result);
        break;
    }

    if (opts.output) {
      const outAbs = path.resolve(opts.output);
      fs.mkdirSync(path.dirname(outAbs), { recursive: true });
      fs.writeFileSync(outAbs, rendered, "utf-8");
    } else {
      console.log(rendered);
    }

    if (opts.failOnContradictions && result.summary.contradicted > 0) {
      process.exit(1);
    }
  });

program
  .command("batch")
  .description("Index a repository once and triage all Markdown vulnerability reports in a directory")
  .requiredOption("-d, --reports-dir <dir>", "Directory containing incoming Markdown reports")
  .option("--repo <dir>", "Path to the target repository", ".")
  .option("--security-md <file>", "Optional custom path to SECURITY.md")
  .option("--policy <file>", "Optional path to .vulngate.json policy file")
  .option("-f, --format <fmt>", "Output format: terminal | markdown | json | sarif", "terminal")
  .option("-o, --output <file>", "Write formatted batch report to a file")
  .option("--fail-on-contradictions", "Exit with code 1 when any report contains contradictions", false)
  .option("--fail-on-ratio <ratio>", "Exit with code 1 when any report's contradiction ratio meets or exceeds this threshold (0-1)")
  .action((opts: {
    reportsDir: string;
    repo: string;
    securityMd?: string;
    policy?: string;
    format: string;
    output?: string;
    failOnContradictions: boolean;
    failOnRatio?: string;
  }) => {
    const policy = opts.policy ? loadPolicy(opts.policy) : discoverPolicy(opts.repo);
    const batch = withReadableRepo(() =>
      verifyReportsBatch({
        repoPath: opts.repo,
        reportsDir: opts.reportsDir,
        securityMdPath: opts.securityMd,
        policy,
      }),
    );

    let rendered: string;
    switch (opts.format.toLowerCase()) {
      case "markdown":
      case "md":
        rendered = renderBatchMarkdown(batch);
        break;
      case "json":
        rendered = JSON.stringify(batch, null, 2);
        break;
      case "sarif":
        rendered = JSON.stringify(renderBatchSarif(batch), null, 2);
        break;
      default:
        rendered = renderBatchTerminal(batch);
        break;
    }

    if (opts.output) {
      const outAbs = path.resolve(opts.output);
      fs.mkdirSync(path.dirname(outAbs), { recursive: true });
      fs.writeFileSync(outAbs, rendered, "utf-8");
    } else {
      console.log(rendered);
    }

    if (opts.failOnContradictions && batch.totalContradictions > 0) {
      process.exit(1);
    }
    const ratioRaw = opts.failOnRatio !== undefined ? Number.parseFloat(opts.failOnRatio) : policy?.failOnRatio;
    if (ratioRaw !== undefined && Number.isFinite(ratioRaw) && batch.reports.some(({ summary }) => {
      // Compare the checked fraction before rounding the displayed ratio.
      const checked = summary.verified + summary.contradicted;
      const ratio = checked > 0 ? summary.contradicted / checked : 0;
      return ratio >= ratioRaw;
    })) {
      process.exit(1);
    }
  });

program
  .command("demo")
  .description("Generate 3 offline sample reports (grounded, slop, insufficient evidence) and run VulnGate")
  .option("--out-dir <dir>", "Optional directory to save the generated sample repo and reports")
  .action((opts: { outDir?: string }) => {
    const result = runDemo(opts.outDir);
    console.log(renderDemoOutput(result));
  });

program
  .command("mcp")
  .description("Run VulnGate as a stdio MCP server (JSON-RPC 2.0)")
  .option("--allow-root <dir>", "Optional directory root restricting file/repo reads via MCP tools")
  .action(async (opts: { allowRoot?: string }) => {
    await serveMcpStdio({ allowRoot: opts.allowRoot });
  });

program.parse();
