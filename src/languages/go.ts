import type { LanguageAdapter, SymbolInfo } from "../types.js";

const GO_FUNC_RE =
  /^func\s+(?:\(\s*[A-Za-z_][A-Za-z0-9_]*\s+\*?([A-Za-z_][A-Za-z0-9_]*)\s*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*(?:\[[^\]]*\])?\s*\(/;
const GO_TYPE_RE = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+(struct|interface)\b/;

export class GoAdapter implements LanguageAdapter {
  readonly name = "go";
  readonly extensions = [".go"] as const;

  extractSymbols(content: string, relativePath: string): SymbolInfo[] {
    const lines = content.split(/\r?\n/);
    const symbols: SymbolInfo[] = [];
    let inBlockComment = false;

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i] ?? "";
      const trimmed = raw.trim();
      const lineNo = i + 1;

      if (inBlockComment) {
        if (trimmed.includes("*/")) inBlockComment = false;
        continue;
      }
      if (trimmed.startsWith("/*")) {
        if (!trimmed.includes("*/")) inBlockComment = true;
        continue;
      }
      if (trimmed.startsWith("//")) continue;

      const funcMatch = raw.match(GO_FUNC_RE);
      if (funcMatch) {
        const receiver = funcMatch[1];
        const name = funcMatch[2]!;
        symbols.push({
          name,
          qualifiedName: receiver ? `${receiver}.${name}` : name,
          kind: receiver ? "method" : "function",
          filePath: relativePath,
          startLine: lineNo,
          endLine: lineNo,
        });
        continue;
      }

      const typeMatch = raw.match(GO_TYPE_RE);
      if (typeMatch) {
        const name = typeMatch[1]!;
        const kind = typeMatch[2] === "interface" ? "interface" : "type";
        symbols.push({
          name,
          qualifiedName: name,
          kind,
          filePath: relativePath,
          startLine: lineNo,
          endLine: lineNo,
        });
      }
    }

    return symbols;
  }
}
