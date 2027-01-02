import { describe, expect, it } from "vitest";
import { extractClaimsFromMarkdown } from "../src/extractor/markdown-extractor.js";
import { GoAdapter } from "../src/languages/go.js";
import { PythonAdapter } from "../src/languages/python.js";
import { TypeScriptJavaScriptAdapter } from "../src/languages/ts-js.js";

describe("Markdown claim extractor", () => {
  it("extracts paths, line ranges, symbols, snippets, dependencies, and CVE/CWE IDs", () => {
    const md = `
# Path Traversal in Archive Extractor (CWE-22)

In \`src/server/upload.ts:14-22\`, the function \`extractArchiveUnsafe()\` fails to sanitize entry paths when using \`tar@6.1.0\`.
See also package \`express\` version \`4.18.2\` (related to CVE-2026-12345).

\`\`\`ts
export function extractArchiveUnsafe(zipPath: string, outDir: string) {
  return path.join(outDir, entry.name);
}
\`\`\`

Compare with https://github.com/example/repo/blob/main/README.md (should not be treated as local path).
`;

    const claims = extractClaimsFromMarkdown(md);
    expect(claims.filePaths).toContain("src/server/upload.ts");
    expect(claims.filePaths.some((p) => p.includes("github.com"))).toBe(false);
    expect(claims.lineRefs).toEqual([{ path: "src/server/upload.ts", startLine: 14, endLine: 22 }]);
    expect(claims.symbols).toContain("extractArchiveUnsafe");
    expect(claims.dependencies.map((d) => d.raw)).toEqual(["tar@6.1.0", "express@4.18.2"]);
    expect(claims.snippets).toHaveLength(1);
    expect(claims.snippets[0]?.associatedPath).toBe("src/server/upload.ts");
    expect(claims.cveIds).toEqual(["CVE-2026-12345"]);
    expect(claims.cweIds).toEqual(["CWE-22"]);
  });

  it("extracts Scala CLI scripts, keeps longer extensions whole, and ignores emails and IP addresses", () => {
    const md = [
      "In `build.sc:12`, the helper uses `github.com/BurntSushi/toml@1.4.0`.",
      "The styles in `src/theme.scss:3`, the model in `src/Main.scala:4` and the service in `src/App.cs:5` are unrelated.",
      "Contact alice@example.com or 192.168.1.1 for details.",
    ].join("\n");
    const claims = extractClaimsFromMarkdown(md);

    expect(claims.filePaths).toEqual(expect.arrayContaining(["build.sc", "src/theme.scss", "src/Main.scala", "src/App.cs"]));
    expect(claims.filePaths).not.toContain("src/theme.sc");
    expect(claims.lineRefs).toEqual(expect.arrayContaining([
      { path: "build.sc", startLine: 12, endLine: undefined },
      { path: "src/theme.scss", startLine: 3, endLine: undefined },
    ]));
    expect(claims.dependencies.map((d) => d.raw)).toEqual(["github.com/BurntSushi/toml@1.4.0"]);
    expect(claims.dependencies.some((d) => d.name.includes("alice") || d.name.includes("192.168"))).toBe(false);
  });

  it("ignores language builtins like eval() and execSync() so valid reports do not false-contradict", () => {
    const md = "In `src/app.py`, user input reaches `eval()` and `execSync()` via `handleUserUpload()`.";
    const claims = extractClaimsFromMarkdown(md);
    expect(claims.symbols).toContain("handleUserUpload");
    expect(claims.symbols).not.toContain("eval");
    expect(claims.symbols).not.toContain("execSync");
  });
});

describe("Language AST adapters", () => {
  it("extracts TypeScript functions, classes, methods, and arrow exports accurately", () => {
    const src = `
export class AuthController {
  async verifySession(token: string, req: unknown) {
    return Boolean(token && req);
  }
}

export function parseUploadHeader(raw: string) {
  return raw.trim();
}

export const sanitizePath = (input: string) => input.replace(/\\.\\./g, "");
`;
    const syms = new TypeScriptJavaScriptAdapter().extractSymbols(src, "src/auth.ts");
    const names = syms.map((s) => s.qualifiedName);
    expect(names).toContain("AuthController");
    expect(names).toContain("AuthController.verifySession");
    expect(names).toContain("parseUploadHeader");
    expect(names).toContain("sanitizePath");
  });

  it("extracts Python classes and methods while ignoring docstrings and comments", () => {
    const src = `
class TokenService:
    """
    def fake_inside_docstring():
        pass
    """
    def verify_jwt(self, token: str):
        return True

async def handle_webhook(payload, sig):
    return payload
`;
    const syms = new PythonAdapter().extractSymbols(src, "app/auth.py");
    const names = syms.map((s) => s.qualifiedName);
    expect(names).toContain("TokenService");
    expect(names).toContain("TokenService.verify_jwt");
    expect(names).toContain("handle_webhook");
    expect(names).not.toContain("fake_inside_docstring");
  });

  it("extracts Go functions, receiver methods, and struct/interface types", () => {
    const src = `
package server

type ArchiveReader struct{}

func (a *ArchiveReader) ExtractSafe(dst string) error {
	return nil
}

func ParseHeader(raw []byte) string {
	return string(raw)
}
`;
    const syms = new GoAdapter().extractSymbols(src, "pkg/archive.go");
    const names = syms.map((s) => s.qualifiedName);
    expect(names).toContain("ArchiveReader");
    expect(names).toContain("ArchiveReader.ExtractSafe");
    expect(names).toContain("ParseHeader");
  });
});
