import type { LanguageAdapter, SymbolInfo } from "../types.js";

const RUST_FN_RE = /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?(?:const\s+)?(?:extern\s+"[^"]+"\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>]*>)?\s*\(/;
const RUST_TYPE_RE = /^\s*(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait)\s+([A-Za-z_][A-Za-z0-9_]*)\b/;
const RUST_IMPL_RE =
  /^\s*(?:unsafe\s+)?impl(?:<[^>]*>)?\s+(?:.+?\s+for\s+)?(?:[A-Za-z0-9_]+::)*([A-Za-z_][A-Za-z0-9_]*)\s*(?:<|\{|where\b|$)/;

export class RustAdapter implements LanguageAdapter {
  readonly name = "rust";
  readonly extensions = [".rs"] as const;

  extractSymbols(content: string, relativePath: string): SymbolInfo[] {
    const lines = content.split(/\r?\n/);
    const symbols: SymbolInfo[] = [];
    let inBlockComment = false;
    let currentImpl: string | null = null;
    let implBraceDepth = 0;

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

      const openBraces = (raw.match(/\{/g) ?? []).length;
      const closeBraces = (raw.match(/\}/g) ?? []).length;

      const implMatch = raw.match(RUST_IMPL_RE);
      if (implMatch && currentImpl === null) {
        currentImpl = implMatch[1]!;
        implBraceDepth = openBraces - closeBraces;
        continue;
      }

      const fnMatch = raw.match(RUST_FN_RE);
      if (fnMatch) {
        const name = fnMatch[1]!;
        const isMethod = currentImpl !== null && implBraceDepth > 0;
        symbols.push({
          name,
          qualifiedName: isMethod ? `${currentImpl}.${name}` : name,
          kind: isMethod ? "method" : "function",
          filePath: relativePath,
          startLine: lineNo,
          endLine: lineNo,
        });
      } else {
        const typeMatch = raw.match(RUST_TYPE_RE);
        if (typeMatch) {
          const kind = typeMatch[1] === "trait" ? "interface" : "type";
          const name = typeMatch[2]!;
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

      if (currentImpl !== null) {
        implBraceDepth += openBraces - closeBraces;
        if (implBraceDepth <= 0) {
          currentImpl = null;
          implBraceDepth = 0;
        }
      }
    }

    return symbols;
  }
}
