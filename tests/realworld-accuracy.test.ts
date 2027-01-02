import { describe, expect, it } from "vitest";
import {
  buildRepoIndex,
  extractClaimsFromMarkdown,
  GoAdapter,
  JavaAdapter,
  NpmLockfileAdapter,
  PythonAdapter,
  TypeScriptJavaScriptAdapter,
  verifyWithIndex,
} from "../src/index.js";

describe("real-world GitHub evaluation accuracy fixes", () => {
  it("does not truncate .cs/.tsx/.kts blob URLs to shorter extensions", () => {
    const md = [
      "See <https://github.com/restsharp/RestSharp/blob/777bf19/src/RestSharp/Request/HttpRequestMessageExtensions.cs#L32>",
      "And https://github.com/org/repo/blob/main/web/src/App.tsx#L10",
      "And https://github.com/org/repo/blob/main/build.gradle.kts#L5",
    ].join("\n");

    const claims = extractClaimsFromMarkdown(md);
    expect(claims.filePaths).toContain("src/RestSharp/Request/HttpRequestMessageExtensions.cs");
    expect(claims.filePaths).toContain("web/src/App.tsx");
    expect(claims.filePaths).toContain("build.gradle.kts");
    expect(claims.filePaths).not.toContain("src/RestSharp/Request/HttpRequestMessageExtensions.c");
    expect(claims.filePaths).not.toContain("web/src/App.ts");
  });

  it("ignores common Python/PHP stdlib symbols and flags ambiguous owners for repo-aware filtering", () => {
    const md = "Calls `codecs.lookup()`, `parse_url()`, and `File.expand_path()` on user input.";
    const claims = extractClaimsFromMarkdown(md);
    expect(claims.symbols).not.toContain("codecs.lookup");
    expect(claims.symbols).not.toContain("parse_url");
    expect(claims.symbols).toContain("File.expand_path");
  });

  it("extracts CommonJS property, prototype, exports, and class-property arrow functions", () => {
    const adapter = new TypeScriptJavaScriptAdapter();
    const code = `
      res.location = function location(url) { return url; };
      res.redirect = function redirect(url) { return this.location(url); };
      exports.parseHeader = (raw) => raw.trim();
      module.exports.stripPrefix = function(s) { return s; };
      Router.prototype.handleRequest = function(req, res) {};
      class Service {
        dispatch = async (item) => item;
      }
      enum Mode { Fast, Safe }
      namespace Utils {}
    `;
    const syms = adapter.extractSymbols(code, "lib/response.js");
    const names = syms.map((s) => s.qualifiedName);
    expect(names).toContain("res.location");
    expect(names).toContain("res.redirect");
    expect(names).toContain("exports.parseHeader");
    expect(names).toContain("exports.stripPrefix");
    expect(names).toContain("Router.handleRequest");
    expect(names).toContain("Service.dispatch");
    expect(names).toContain("Mode");
    expect(names).toContain("Utils");
  });

  it("extracts multi-line Python def signatures", () => {
    const adapter = new PythonAdapter();
    const py = `
class MultiPartParser:
    async def parse_request(
        self,
        boundary: bytes,
        charset: str = "utf-8",
    ) -> dict:
        return {}
`;
    const syms = adapter.extractSymbols(py, "starlette/formparsers.py");
    expect(syms.find((s) => s.name === "parse_request")).toMatchObject({
      qualifiedName: "MultiPartParser.parse_request",
      kind: "method",
      paramCount: 3,
    });
  });

  it("extracts multi-line Go func signatures", () => {
    const adapter = new GoAdapter();
    const go = `
func (c *Conn) WritePrepared(
    messageType int,
    data []byte,
) error {
    return nil
}
`;
    const syms = adapter.extractSymbols(go, "conn.go");
    expect(syms.find((s) => s.name === "WritePrepared")).toMatchObject({
      qualifiedName: "Conn.WritePrepared",
      kind: "method",
    });
  });

  it("extracts Java package-private methods and restores outer class scope after nested classes", () => {
    const adapter = new JavaAdapter();
    const java = `
public class Outer {
    static class Inner {
        void innerWork(String s) {
        }
    }
    String sanitizeInput(String raw) {
        return raw;
    }
}
`;
    const syms = adapter.extractSymbols(java, "Outer.java");
    expect(syms.map((s) => s.qualifiedName)).toContain("Inner.innerWork");
    expect(syms.map((s) => s.qualifiedName)).toContain("Outer.sanitizeInput");
  });

  it("indexes package.json self name/version and ignores local file:/workspace: specifiers", () => {
    const adapter = new NpmLockfileAdapter();
    const deps = adapter.parse(
      JSON.stringify({
        name: "express",
        version: "5.3.0",
        dependencies: {
          "local-pkg": "file:../..",
          "ws-pkg": "workspace:*",
          qs: "^6.14.0",
        },
      }),
      "package.json",
    );
    expect(deps).toEqual([
      { name: "express", version: "5.3.0", sourceFile: "package.json", ecosystem: "npm" },
      { name: "qs", version: "^6.14.0", sourceFile: "package.json", ecosystem: "npm" },
    ]);
  });

  it("exports buildRepoIndex and verifyWithIndex from public entrypoint", () => {
    expect(typeof buildRepoIndex).toBe("function");
    expect(typeof verifyWithIndex).toBe("function");
  });

  it("handles ```c# / ```c++ fenced blocks without desynchronizing prose into snippets", () => {
    const md = [
      "### Details",
      "Bug in `src/Client.cs`.",
      "",
      "### PoC",
      "```c#",
      "class Program { static void Main() {} }",
      "```",
      "",
      "This application is vulnerable: send header `User-Agent: test`.",
      "",
      "```bash",
      "curl http://localhost/status",
      "```",
      "",
      "The response body matches expectations: OK.",
      "",
      "```http",
      "GET /status HTTP/1.1",
      "```",
    ].join("\n");

    const claims = extractClaimsFromMarkdown(md);
    expect(claims.snippets).toEqual([]);
  });

  it("keeps ambiguous owner symbols when repo defines that class and ignores them otherwise", () => {
    const claims = extractClaimsFromMarkdown("Calls `Headers.BypassUnsafe()` and `File.expand_path()`.");
    expect(claims.symbols).toContain("Headers.BypassUnsafe");
    expect(claims.symbols).toContain("File.expand_path");

    const fakeIndex = {
      repoPath: ".",
      files: new Set<string>(["cs/Headers.cs"]),
      fileContents: new Map<string, string>(),
      symbols: [],
      symbolsByName: new Map([
        ["Headers", [{ name: "Headers", qualifiedName: "Headers", kind: "class" as const, filePath: "cs/Headers.cs", startLine: 1, endLine: 10 }]],
      ]),
      dependencies: new Map(),
      outOfScopePatterns: [],
    };
    const res = verifyWithIndex(fakeIndex, "Calls `Headers.BypassUnsafe()` and `File.expand_path()`.");
    expect(res.results.filter((r) => r.status === "contradicted").map((r) => r.claim)).toEqual(["Headers.BypassUnsafe"]);
  });

  it("extracts Ruby Class#method and PHP Namespace\\Class notation from real GHSAs", () => {
    const claims = extractClaimsFromMarkdown(
      "`Rack::Directory#get` delegates to `GuzzleHttp\\Client` and rejects `Rack::Multipart::Parser#fake_helper`.",
    );
    expect(claims.symbols).toContain("Rack.Directory.get");
    expect(claims.symbols).toContain("GuzzleHttp.Client");
    expect(claims.symbols).toContain("Rack.Multipart.Parser.fake_helper");
  });

  it("resolves Rust impl<'a> Trait for crate::sub::Type correctly", async () => {
    const { RustAdapter } = await import("../src/index.js");
    const adapter = new RustAdapter();
    const rs = `
pub struct ArchiveGuard;
impl<'a> Guard<'a> for crate::sub::ArchiveGuard<'a> {
    pub fn check_path(&self) -> bool {
        true
    }
}
`;
    const syms = adapter.extractSymbols(rs, "src/guard.rs");
    expect(syms.find((s) => s.name === "check_path")?.qualifiedName).toBe("ArchiveGuard.check_path");
  });
});
