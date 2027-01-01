import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { TOOL_VERSION } from "../src/engine.js";
import { serveMcpStdio } from "../src/mcp.js";

const tmpDirs: string[] = [];

afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

async function runRpc(lines: string[], allowRoot?: string): Promise<Array<Record<string, unknown>>> {
  const input = new PassThrough();
  const output = new PassThrough();
  const chunks: string[] = [];
  output.on("data", (d) => chunks.push(String(d)));
  input.end(`${lines.join("\n")}\n`);
  await serveMcpStdio({ input, output, allowRoot });
  return chunks
    .join("")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

describe("VulnGate stdio MCP server", () => {
  it("serves initialize, tools/list, grounded/slop verification, and markdown card output", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-mcp-"));
    tmpDirs.push(dir);
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "src", "auth.ts"),
      "export function verifyToken(t: string): boolean { return t.length > 10; }\n",
    );
    const reportFile = path.join(dir, "slop.md");
    fs.writeFileSync(reportFile, "Issue in `src/fake.ts:10`, `hallucinatedApi()`.");

    const responses = await runRpc(
      [
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
        JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
        JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: {
            name: "vulngate_verify_report",
            arguments: { repo_path: dir, report_markdown: "In `src/auth.ts:1`, `verifyToken()` runs." },
          },
        }),
        JSON.stringify({
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: {
            name: "vulngate_verify_file",
            arguments: { repo_path: dir, report_path: reportFile, format: "markdown" },
          },
        }),
      ],
      dir,
    );

    expect(responses).toHaveLength(4);
    expect((responses[0]!.result as { serverInfo: unknown }).serverInfo).toEqual({
      name: "vulngate",
      version: TOOL_VERSION,
    });
    const toolNames = (responses[1]!.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
    expect(toolNames).toEqual(["vulngate_verify_report", "vulngate_verify_file"]);

    const okText = ((responses[2]!.result as { content: Array<{ text: string }> }).content[0]!).text;
    const okJson = JSON.parse(okText) as { summary: { contradicted: number; verified: number } };
    expect(okJson.summary.contradicted).toBe(0);
    expect(okJson.summary.verified).toBeGreaterThanOrEqual(2);

    const cardText = ((responses[3]!.result as { content: Array<{ text: string }> }).content[0]!).text;
    expect(cardText).toContain("VulnGate Objective Fact-Check Ledger");
    expect(cardText).toContain("contradicted");
  });

  it("enforces --allow-root and returns JSON-RPC errors on malformed input", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-mcp-root-"));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-mcp-out-"));
    tmpDirs.push(root, outside);

    const responses = await runRpc(
      [
        "{bad json",
        JSON.stringify({ jsonrpc: "2.0", id: 9, method: "nope/method" }),
        JSON.stringify({
          jsonrpc: "2.0",
          id: 10,
          method: "tools/call",
          params: {
            name: "vulngate_verify_report",
            arguments: { repo_path: outside, report_markdown: "hi" },
          },
        }),
      ],
      root,
    );

    expect((responses[0]!.error as { code: number }).code).toBe(-32700);
    expect((responses[1]!.error as { code: number }).code).toBe(-32601);
    expect((responses[2]!.result as { isError: boolean }).isError).toBe(true);
    expect(((responses[2]!.result as { content: Array<{ text: string }> }).content[0]!).text).toContain(
      "outside allowed root",
    );
  });
});
