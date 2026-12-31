import type { LanguageAdapter, SymbolInfo } from "../types.js";

const CS_TYPE_RE =
  /^\s*(?:(?:public|private|protected|internal|abstract|sealed|static|partial|readonly|unsafe|new|file)\s+)*(class|record(?:\s+struct|\s+class)?|interface|struct|enum)\s+([A-Za-z_][A-Za-z0-9_]*)\b/;
const CS_METHOD_RE =
  /^\s*(?:(?:public|private|protected|internal|static|virtual|override|abstract|sealed|async|extern|unsafe|new|partial)\s+)+(?:[A-Za-z_][A-Za-z0-9_.<>,[\]\s?]*)\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]+>)?\s*\([^)]*\)\s*(?:where\b[^{;]*?)?(?:$|[{=])/;

const IGNORED_NAMES = new Set(["if", "for", "foreach", "while", "switch", "catch", "lock", "using", "return", "throw", "new", "when"]);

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
    if (ch === "{") delta++;
    else if (ch === "}") delta--;
  }
  return delta;
}

/**
 * Lightweight zero-native-dependency C# symbol adapter (`.cs`).
 * Extracts classes, records, structs, interfaces, enums, and methods (including async/expression-bodied).
 */
export class CSharpAdapter implements LanguageAdapter {
  readonly name = "csharp";
  readonly extensions = [".cs"] as const;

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
      cleaned = cleaned.replace(/\/\*[\s\S]*?\*\//g, " ");
      const blockStart = cleaned.indexOf("/*");
      if (blockStart !== -1) {
        cleaned = cleaned.slice(0, blockStart);
        inBlockComment = true;
      }

      const trimmed = cleaned.trim();
      const skipDecl = !trimmed || trimmed.startsWith("//") || trimmed.startsWith("[") || trimmed.startsWith("#");

      if (!skipDecl) {
        const typeMatch = cleaned.match(CS_TYPE_RE);
        if (typeMatch) {
          const rawKw = typeMatch[1]!.toLowerCase();
          const name = typeMatch[2]!;
          symbols.push({
            name,
            qualifiedName: name,
            kind: rawKw === "interface" ? "interface" : "class",
            filePath: relativePath,
            startLine: lineNo,
            endLine: lineNo,
          });
          // Primary-constructor records ending with `;` have no body block.
          if (!trimmed.endsWith(";")) {
            typeStack.push({ name, depth: braceDepth + 1, opened: false });
          }
        } else {
          const methodMatch = cleaned.match(CS_METHOD_RE);
          if (methodMatch) {
            const name = methodMatch[1]!;
            if (!IGNORED_NAMES.has(name.toLowerCase())) {
              const owner = typeStack[typeStack.length - 1];
              symbols.push({
                name,
                qualifiedName: owner ? `${owner.name}.${name}` : name,
                kind: "method",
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
