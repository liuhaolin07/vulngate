import type { LanguageAdapter, SymbolInfo } from "../types.js";

const PHP_TYPE_RE =
  /^\s*(?:(?:abstract|final|readonly)\s+)*(class|interface|trait|enum)\s+([A-Za-z_][A-Za-z0-9_]*)\b/;
const PHP_FUNCTION_RE =
  /^\s*(?:(?:public|protected|private|static|abstract|final)\s+)*function\s+&?\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/;

const IGNORED_NAMES = new Set(["if", "for", "foreach", "while", "switch", "match", "catch", "return", "throw"]);

function countBraceDelta(line: string): number {
  let delta = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    const prev = i > 0 ? line[i - 1] : "";
    if (!inDouble && ch === "'" && prev !== "\\") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && ch === '"' && prev !== "\\") {
      inDouble = !inDouble;
      continue;
    }
    if (inSingle || inDouble) continue;
    if (ch === "/" && line[i + 1] === "/") break;
    if (ch === "#" && line[i + 1] !== "[") break;
    if (ch === "{") delta++;
    else if (ch === "}") delta--;
  }
  return delta;
}

/**
 * Lightweight zero-native-dependency PHP symbol adapter (`.php`).
 * Extracts classes (including abstract/final/readonly), interfaces, traits, enums,
 * top-level functions, and class/trait/interface methods.
 */
export class PhpAdapter implements LanguageAdapter {
  readonly name = "php";
  readonly extensions = [".php"] as const;

  extractSymbols(content: string, relativePath: string): SymbolInfo[] {
    const lines = content.split(/\r?\n/);
    const symbols: SymbolInfo[] = [];
    const typeStack: Array<{ name: string; depth: number; opened: boolean }> = [];
    let braceDepth = 0;
    let inBlockComment = false;

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i] ?? "";
      const lineNo = i + 1;

      let cleaned = raw;
      if (inBlockComment) {
        const endIdx = cleaned.indexOf("*/");
        if (endIdx === -1) continue;
        cleaned = cleaned.slice(endIdx + 2);
        inBlockComment = false;
      }
      // Strip inline /* ... */ comments and detect multi-line comment starts.
      cleaned = cleaned.replace(/\/\*[\s\S]*?\*\//g, " ");
      const blockStart = cleaned.indexOf("/*");
      if (blockStart !== -1) {
        cleaned = cleaned.slice(0, blockStart);
        inBlockComment = true;
      }

      const trimmed = cleaned.trim();
      const skipDecl =
        !trimmed ||
        trimmed.startsWith("//") ||
        (trimmed.startsWith("#") && !trimmed.startsWith("#[")) ||
        trimmed.startsWith("#[");

      if (!skipDecl) {
        const typeMatch = cleaned.match(PHP_TYPE_RE);
        if (typeMatch) {
          const kw = typeMatch[1]!;
          const name = typeMatch[2]!;
          symbols.push({
            name,
            qualifiedName: name,
            kind: kw === "interface" ? "interface" : "class",
            filePath: relativePath,
            startLine: lineNo,
            endLine: lineNo,
          });
          typeStack.push({ name, depth: braceDepth + 1, opened: false });
        } else {
          const fnMatch = cleaned.match(PHP_FUNCTION_RE);
          if (fnMatch) {
            const name = fnMatch[1]!;
            if (!IGNORED_NAMES.has(name.toLowerCase())) {
              const owner = typeStack[typeStack.length - 1];
              symbols.push({
                name,
                qualifiedName: owner ? `${owner.name}.${name}` : name,
                kind: owner ? "method" : "function",
                filePath: relativePath,
                startLine: lineNo,
                endLine: lineNo,
              });
            }
          }
        }
      }

      braceDepth += countBraceDelta(cleaned);
      for (const entry of typeStack) {
        if (!entry.opened && braceDepth >= entry.depth) {
          entry.opened = true;
        }
      }
      while (typeStack.length > 0) {
        const top = typeStack[typeStack.length - 1]!;
        if (top.opened && braceDepth < top.depth) {
          typeStack.pop();
        } else {
          break;
        }
      }
    }

    return symbols;
  }
}
