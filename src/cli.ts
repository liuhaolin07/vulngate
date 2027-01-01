#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { Command } from "commander";
import { TOOL_VERSION, verifyReport } from "./engine.js";
import { serveMcpStdio } from "./mcp.js";
import { renderMarkdownCard } from "./reporters/markdown.js";
import { renderSarifReport } from "./reporters/sarif.js";
import { renderTerminalReport } from "./reporters/terminal.js";

const program = new Command();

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
  .option("-f, --format <fmt>", "Output format: terminal | markdown | json | sarif", "terminal")
  .option("-o, --output <file>", "Write formatted report to a file")
  .option("--fail-on-contradictions", "Exit with code 1 when factual contradictions are detected", false)
  .action((opts: {
    report: string;
    repo: string;
    securityMd?: string;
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
    const result = verifyReport({
      repoPath: opts.repo,
      reportMarkdown,
      reportSource: path.basename(reportPath),
      securityMdPath: opts.securityMd,
    });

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
  .command("mcp")
  .description("Run VulnGate as a stdio MCP server (JSON-RPC 2.0)")
  .option("--allow-root <dir>", "Optional directory root restricting file/repo reads via MCP tools")
  .action(async (opts: { allowRoot?: string }) => {
    await serveMcpStdio({ allowRoot: opts.allowRoot });
  });

program.parse();
