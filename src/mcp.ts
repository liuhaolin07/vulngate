import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Readable, Writable } from "node:stream";
import { verifyReportsBatch } from "./batch.js";
import { TOOL_VERSION, verifyReport } from "./engine.js";
import { loadPolicy } from "./policy.js";
import { renderMarkdownCard } from "./reporters/markdown.js";

const PROTOCOL_VERSION = "2024-11-05";

export const MCP_TOOLS = [
  {
    name: "vulngate_verify_report",
    description:
      "Deterministically fact-check an incoming Markdown vulnerability report against a local repository at HEAD across 6 dimensions (paths, 9-language AST symbols, snippets & fabricated calls, 5-ecosystem lockfiles, SECURITY.md scope, reachability). Zero LLM calls.",
    inputSchema: {
      type: "object",
      properties: {
        repo_path: { type: "string", description: "Path to the target repository directory." },
        report_markdown: { type: "string", description: "Raw Markdown text of the vulnerability report." },
        report_source: { type: "string", description: "Optional report label." },
        security_md_path: { type: "string", description: "Optional custom SECURITY.md path." },
        format: {
          type: "string",
          enum: ["json", "markdown"],
          description: "Output format (default: json).",
        },
      },
      required: ["repo_path", "report_markdown"],
      additionalProperties: false,
    },
  },
  {
    name: "vulngate_verify_file",
    description:
      "Deterministically fact-check a Markdown vulnerability report file on disk against a local repository at HEAD.",
    inputSchema: {
      type: "object",
      properties: {
        repo_path: { type: "string", description: "Path to the target repository directory." },
        report_path: { type: "string", description: "Path to the Markdown vulnerability report file." },
        security_md_path: { type: "string", description: "Optional custom SECURITY.md path." },
        format: {
          type: "string",
          enum: ["json", "markdown"],
          description: "Output format (default: json).",
        },
      },
      required: ["repo_path", "report_path"],
      additionalProperties: false,
    },
  },
  {
    name: "vulngate_batch_triage",
    description:
      "Deterministically fact-check and rank a folder of Markdown vulnerability reports against a local repository at HEAD. Returns compact ranked JSON for rapid triage.",
    inputSchema: {
      type: "object",
      properties: {
        repo_path: { type: "string", description: "Path to the target repository directory." },
        reports_dir: { type: "string", description: "Directory containing Markdown report files." },
        policy_path: { type: "string", description: "Optional path to a .vulngate.json policy file." },
        max_reports: {
          type: "integer",
          minimum: 1,
          description: "Maximum number of ranked report summaries to return (default: 50).",
        },
      },
      required: ["repo_path", "reports_dir"],
      additionalProperties: false,
    },
  },
] as const;

function resolveAllowedPath(rawPath: string, allowRoot?: string): string {
  const resolved = path.resolve(rawPath);
  if (allowRoot) {
    const rootResolved = path.resolve(allowRoot);
    const rel = path.relative(rootResolved, resolved);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new Error(`Access denied outside allowed root: ${rootResolved}`);
    }
  }
  return resolved;
}

function toolResult(text: string, isError = false): Record<string, unknown> {
  return {
    content: [{ type: "text", text }],
    ...(isError ? { isError: true } : {}),
  };
}

function callTool(
  name: string,
  args: Record<string, unknown>,
  allowRoot?: string,
): Record<string, unknown> {
  try {
    if (name === "vulngate_verify_report") {
      const repoRaw = args.repo_path;
      const reportMd = args.report_markdown;
      if (typeof repoRaw !== "string" || !repoRaw.trim()) {
        return toolResult(JSON.stringify({ error: "'repo_path' must be a non-empty string" }), true);
      }
      if (typeof reportMd !== "string") {
        return toolResult(JSON.stringify({ error: "'report_markdown' must be a string" }), true);
      }
      const repoPath = resolveAllowedPath(repoRaw, allowRoot);
      const secPath =
        typeof args.security_md_path === "string" && args.security_md_path.trim()
          ? resolveAllowedPath(args.security_md_path, allowRoot)
          : undefined;
      const report = verifyReport({
        repoPath,
        reportMarkdown: reportMd,
        reportSource: typeof args.report_source === "string" ? args.report_source : "<mcp-report>",
        securityMdPath: secPath,
      });
      const fmt = String(args.format ?? "json").toLowerCase();
      return toolResult(fmt === "markdown" ? renderMarkdownCard(report) : JSON.stringify(report, null, 2));
    }

    if (name === "vulngate_verify_file") {
      const repoRaw = args.repo_path;
      const reportFileRaw = args.report_path;
      if (typeof repoRaw !== "string" || !repoRaw.trim()) {
        return toolResult(JSON.stringify({ error: "'repo_path' must be a non-empty string" }), true);
      }
      if (typeof reportFileRaw !== "string" || !reportFileRaw.trim()) {
        return toolResult(JSON.stringify({ error: "'report_path' must be a non-empty string" }), true);
      }
      const repoPath = resolveAllowedPath(repoRaw, allowRoot);
      const reportFile = resolveAllowedPath(reportFileRaw, allowRoot);
      const secPath =
        typeof args.security_md_path === "string" && args.security_md_path.trim()
          ? resolveAllowedPath(args.security_md_path, allowRoot)
          : undefined;
      if (!fs.existsSync(reportFile)) {
        return toolResult(JSON.stringify({ error: `Report file not found: ${reportFile}` }), true);
      }
      const reportMd = fs.readFileSync(reportFile, "utf-8");
      const report = verifyReport({
        repoPath,
        reportMarkdown: reportMd,
        reportSource: path.basename(reportFile),
        securityMdPath: secPath,
      });
      const fmt = String(args.format ?? "json").toLowerCase();
      return toolResult(fmt === "markdown" ? renderMarkdownCard(report) : JSON.stringify(report, null, 2));
    }

    if (name === "vulngate_batch_triage") {
      const repoRaw = args.repo_path;
      const reportsDirRaw = args.reports_dir;
      if (typeof repoRaw !== "string" || !repoRaw.trim()) {
        return toolResult(JSON.stringify({ error: "'repo_path' must be a non-empty string" }), true);
      }
      if (typeof reportsDirRaw !== "string" || !reportsDirRaw.trim()) {
        return toolResult(JSON.stringify({ error: "'reports_dir' must be a non-empty string" }), true);
      }
      let maxReports = 50;
      if (args.max_reports !== undefined) {
        if (typeof args.max_reports !== "number" || !Number.isInteger(args.max_reports) || args.max_reports < 1) {
          return toolResult(JSON.stringify({ error: "'max_reports' must be a positive integer" }), true);
        }
        maxReports = args.max_reports;
      }

      const repoPath = resolveAllowedPath(repoRaw, allowRoot);
      const reportsDir = resolveAllowedPath(reportsDirRaw, allowRoot);
      const policyPath =
        typeof args.policy_path === "string" && args.policy_path.trim()
          ? resolveAllowedPath(args.policy_path, allowRoot)
          : undefined;
      const policy = policyPath ? loadPolicy(policyPath) : undefined;

      const batch = verifyReportsBatch({ repoPath, reportsDir, policy });
      const limited = batch.reports.slice(0, maxReports);
      return toolResult(
        JSON.stringify(
          {
            totalReports: batch.totalReports,
            returnedReports: limited.length,
            truncated: batch.reports.length > limited.length,
            reportsWithContradictions: batch.reportsWithContradictions,
            totalContradictions: batch.totalContradictions,
            totalVerified: batch.totalVerified,
            dimensionBreakdown: batch.dimensionBreakdown,
            topContradictedClaims: batch.topContradictedClaims,
            reports: limited.map((r) => ({
              reportSource: r.reportSource,
              summary: r.summary,
            })),
          },
          null,
          2,
        ),
      );
    }

    return toolResult(JSON.stringify({ error: `Unknown tool: ${name}` }), true);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return toolResult(JSON.stringify({ error: msg }), true);
  }
}

export function handleRpcMessage(
  msg: Record<string, unknown>,
  allowRoot?: string,
): Record<string, unknown> | null {
  const reqId = msg.id ?? null;
  const method = typeof msg.method === "string" ? msg.method : "";
  const params = msg.params && typeof msg.params === "object" ? (msg.params as Record<string, unknown>) : {};

  if (reqId === null && method.startsWith("notifications/")) {
    return null;
  }

  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id: reqId,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: "vulngate", version: TOOL_VERSION },
      },
    };
  }

  if (method === "ping") {
    return { jsonrpc: "2.0", id: reqId, result: {} };
  }

  if (method === "tools/list") {
    return { jsonrpc: "2.0", id: reqId, result: { tools: MCP_TOOLS } };
  }

  if (method === "tools/call") {
    const name = typeof params.name === "string" ? params.name : "";
    const args = params.arguments && typeof params.arguments === "object"
      ? (params.arguments as Record<string, unknown>)
      : {};
    return {
      jsonrpc: "2.0",
      id: reqId,
      result: callTool(name, args, allowRoot),
    };
  }

  if (reqId === null) return null;
  return {
    jsonrpc: "2.0",
    id: reqId,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

export async function serveMcpStdio(opts?: {
  input?: Readable;
  output?: Writable;
  allowRoot?: string;
}): Promise<void> {
  const input = opts?.input ?? process.stdin;
  const output = opts?.output ?? process.stdout;
  const rl = readline.createInterface({ input, crlfDelay: Infinity });

  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      output.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`,
      );
      continue;
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      output.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } })}\n`,
      );
      continue;
    }

    const resp = handleRpcMessage(parsed as Record<string, unknown>, opts?.allowRoot);
    if (resp !== null) {
      output.write(`${JSON.stringify(resp)}\n`);
    }
  }
}
