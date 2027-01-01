import type { LanguageAdapter, SymbolInfo } from "../types.js";

const CLASS_RE = /^([ \t]*)class\s+([A-Za-z_][A-Za-z0-9_]*)\b/;
const DEF_RE = /^([ \t]*)(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/;
const DEF_MULTILINE_RE = /^([ \t]*)(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)$/;

function countParams(paramText: string): number {
  const cleaned = paramText.trim().replace(/,+$/, "").trim();
  if (!cleaned) return 0;
  let depth = 0;
  let count = 1;
  for (const ch of cleaned) {
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) count++;
  }
  return count;
}

function indentWidth(ws: string): number {
  let width = 0;
  for (const ch of ws) width += ch === "\t" ? 4 : 1;
  return width;
}

/**
 * Deterministic, zero-native-dependency Python structural symbol extractor.
 * Tracks triple-quoted strings and indentation scopes so nested class methods
 * receive accurate qualified names (e.g. `AuthService.verify_token`) and line bounds.
 */
export class PythonAdapter implements LanguageAdapter {
  readonly name = "python";
  readonly extensions = [".py", ".pyi"] as const;

  extractSymbols(content: string, relativePath: string): SymbolInfo[] {
    const lines = content.split(/\r?\n/);
    const symbols: SymbolInfo[] = [];
    const classStack: { name: string; indent: number; index: number }[] = [];
    const defStack: { indent: number; index: number }[] = [];

    let inTripleQuote: string | null = null;

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i] ?? "";
      const lineNo = i + 1;
      const trimmed = rawLine.trim();

      if (inTripleQuote) {
        if (trimmed.includes(inTripleQuote)) {
          inTripleQuote = null;
        }
        continue;
      }

      if (!trimmed || trimmed.startsWith("#")) continue;

      // Track multi-line docstring/string starts that don't close on the same line.
      for (const quote of ['"""', "'''"]) {
        const first = trimmed.indexOf(quote);
        if (first !== -1 && trimmed.indexOf(quote, first + 3) === -1) {
          inTripleQuote = quote;
          break;
        }
      }
      if (inTripleQuote) continue;

      const curIndent = indentWidth(rawLine.match(/^([ \t]*)/)?.[1] ?? "");

      // Close ended definitions/classes when indentation dedents.
      while (defStack.length > 0 && curIndent <= defStack[defStack.length - 1]!.indent) {
        const ended = defStack.pop()!;
        symbols[ended.index]!.endLine = Math.max(symbols[ended.index]!.startLine, lineNo - 1);
      }
      while (classStack.length > 0 && curIndent <= classStack[classStack.length - 1]!.indent) {
        const ended = classStack.pop()!;
        symbols[ended.index]!.endLine = Math.max(symbols[ended.index]!.startLine, lineNo - 1);
      }

      const classMatch = rawLine.match(CLASS_RE);
      if (classMatch) {
        const name = classMatch[2]!;
        const idx = symbols.length;
        symbols.push({
          name,
          qualifiedName: name,
          kind: "class",
          filePath: relativePath,
          startLine: lineNo,
          endLine: lines.length,
        });
        classStack.push({ name, indent: curIndent, index: idx });
        continue;
      }

      const defMatch = rawLine.match(DEF_RE) ?? rawLine.match(DEF_MULTILINE_RE);
      if (defMatch) {
        const name = defMatch[2]!;
        let params = defMatch[3] ?? "";
        // Accumulate multi-line function parameter lists up to the closing `)`.
        if (!rawLine.match(DEF_RE)) {
          let depth = 1;
          for (const ch of params) {
            if (ch === "(") depth++;
            else if (ch === ")") depth--;
          }
          let scan = i + 1;
          while (depth > 0 && scan < lines.length && scan <= i + 25) {
            const nextLine = lines[scan] ?? "";
            for (const ch of nextLine) {
              if (ch === "(") depth++;
              else if (ch === ")") {
                depth--;
                if (depth === 0) break;
              }
              params += ch;
            }
            scan++;
          }
        }
        const enclosingClass = classStack[classStack.length - 1];
        const isMethod = Boolean(enclosingClass && curIndent > enclosingClass.indent);
        const idx = symbols.length;
        symbols.push({
          name,
          qualifiedName: isMethod ? `${enclosingClass!.name}.${name}` : name,
          kind: isMethod ? "method" : "function",
          filePath: relativePath,
          startLine: lineNo,
          endLine: lines.length,
          paramCount: countParams(params),
        });
        defStack.push({ indent: curIndent, index: idx });
      }
    }

    return symbols;
  }
}
