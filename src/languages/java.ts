import type { LanguageAdapter, SymbolInfo } from "../types.js";

const JAVA_TYPE_RE =
  /^\s*(?:(?:public|protected|private|abstract|final|static|sealed|non-sealed)\s+)*(class|interface|enum|record)\s+([A-Za-z_][A-Za-z0-9_]*)\b/;
const JAVA_METHOD_RE =
  /^\s*(?:(?:public|protected|private|static|final|synchronized|abstract|native|default)\s+)+(?:<[^>]+>\s+)?[A-Za-z_][A-Za-z0-9_<>,[\]\s?]*\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^;=]*$/;
const JAVA_PKG_PRIVATE_METHOD_RE =
  /^\s*(?:<[^>]+>\s+)?(?:void|boolean|byte|short|int|long|float|double|char|[A-Z][A-Za-z0-9_<>,[\]?]*)\s+([a-z_][A-Za-z0-9_]*)\s*\([^;=]*$/;

const CONTROL_WORDS = new Set(["if", "for", "while", "switch", "catch", "return", "throw", "new", "synchronized", "else", "do", "try", "assert"]);

export class JavaAdapter implements LanguageAdapter {
  readonly name = "java";
  readonly extensions = [".java"] as const;

  extractSymbols(content: string, relativePath: string): SymbolInfo[] {
    const lines = content.split(/\r?\n/);
    const symbols: SymbolInfo[] = [];
    let inBlockComment = false;
    let braceDepth = 0;
    const classStack: { name: string; depth: number }[] = [];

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
      if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("@")) continue;

      const openBraces = (raw.match(/\{/g) ?? []).length;
      const closeBraces = (raw.match(/\}/g) ?? []).length;
      const currentClass = classStack.length > 0 ? classStack[classStack.length - 1]!.name : null;

      const typeMatch = raw.match(JAVA_TYPE_RE);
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
        if (openBraces - closeBraces > 0) {
          classStack.push({ name, depth: braceDepth + 1 });
        } else {
          classStack.push({ name, depth: braceDepth });
        }
        braceDepth += openBraces - closeBraces;
        continue;
      }

      const methodMatch =
        raw.match(JAVA_METHOD_RE) ??
        (classStack.length > 0 && !trimmed.includes("=") && (trimmed.endsWith("{") || trimmed.endsWith(")") || trimmed.endsWith(","))
          ? raw.match(JAVA_PKG_PRIVATE_METHOD_RE)
          : null);
      if (methodMatch) {
        const name = methodMatch[1]!;
        if (!CONTROL_WORDS.has(name)) {
          symbols.push({
            name,
            qualifiedName: currentClass ? `${currentClass}.${name}` : name,
            kind: "method",
            filePath: relativePath,
            startLine: lineNo,
            endLine: lineNo,
          });
        }
      }

      braceDepth = Math.max(0, braceDepth + openBraces - closeBraces);
      while (classStack.length > 0 && braceDepth < classStack[classStack.length - 1]!.depth) {
        classStack.pop();
      }
    }

    return symbols;
  }
}
