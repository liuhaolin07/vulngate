import type { LanguageAdapter, SymbolInfo } from "../types.js";

// Matches C/C++ struct, union, enum, class definitions (skipping forward declarations).
const CPP_TYPE_RE =
  /^\s*(?:template\s*<[^>]*>\s*)?(?:typedef\s+)?(class|struct|enum(?:\s+class)?|union)\s+(?:[A-Za-z_][A-Za-z0-9_]*\s+)*([A-Za-z_][A-Za-z0-9_]*)\s*(?::[^{;]+)?\{/;
// Matches C/C++ free functions, curl/OpenSSL-style definitions, and qualified C++ methods (`Class::method`).
const C_FUNC_RE =
  /^\s*(?:template\s*<[^>]*>\s*)?(?:(?:static|inline|extern|virtual|explicit|constexpr|consteval|friend|unsigned|signed|struct|enum|const|volatile)\s+)*(?:[A-Za-z_][A-Za-z0-9_:<>]*[\s*&]+)+([A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_~][A-Za-z0-9_]*)?)\s*\(([^;{}]*)\)\s*(?:const|noexcept|override|final|mutable|\s)*\{?\s*$/;
// Matches single-line typedef struct { ... } AliasName; closing lines.
const TYPEDEF_ALIAS_RE = /^\s*\}\s*([A-Za-z_][A-Za-z0-9_]*)\s*;/;
// Matches `#define MACRO_NAME(arg1, ...)` function-like macros often cited in C reports.
const MACRO_FN_RE = /^\s*#\s*define\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/;

const C_CONTROL_WORDS = new Set([
  "if",
  "else",
  "for",
  "while",
  "switch",
  "case",
  "catch",
  "return",
  "sizeof",
  "alignof",
  "typeof",
  "decltype",
  "new",
  "delete",
  "throw",
  "do",
]);

function stripCommentsAndStrings(line: string, state: { inBlock: boolean }): string {
  let out = "";
  let i = 0;
  let inStr: string | null = null;
  while (i < line.length) {
    const ch = line[i]!;
    const next = line[i + 1];
    if (state.inBlock) {
      if (ch === "*" && next === "/") {
        state.inBlock = false;
        i += 2;
      } else {
        i++;
      }
      continue;
    }
    if (inStr) {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === inStr) {
        inStr = null;
      }
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      state.inBlock = true;
      i += 2;
      continue;
    }
    if (ch === "/" && next === "/") {
      break;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function countParams(paramList: string): number {
  const cleaned = paramList.trim();
  if (!cleaned || cleaned === "void") return 0;
  let depth = 0;
  let count = 1;
  for (const ch of cleaned) {
    if (ch === "(" || ch === "<") depth++;
    else if (ch === ")" || ch === ">") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) count++;
  }
  return count;
}

/**
 * Zero-native-dependency C/C++ symbol extractor supporting curl/OpenSSL-style
 * headers and implementations, C++ classes, qualified `Class::method` defs,
 * typedef structs, and function-like macros.
 */
export class CLanguageAdapter implements LanguageAdapter {
  readonly name = "c-cpp";
  readonly extensions = [".c", ".h", ".cc", ".cpp", ".cxx", ".hh", ".hpp", ".hxx"] as const;

  extractSymbols(content: string, relativePath: string): SymbolInfo[] {
    const lines = content.split(/\r?\n/);
    const symbols: SymbolInfo[] = [];
    const seen = new Set<string>();
    const state = { inBlock: false };
    let braceDepth = 0;
    const classStack: { name: string; depth: number }[] = [];

    const pushSym = (sym: SymbolInfo): void => {
      const key = `${sym.qualifiedName}:${sym.startLine}`;
      if (seen.has(key)) return;
      seen.add(key);
      symbols.push(sym);
    };

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i] ?? "";
      const lineNo = i + 1;
      const cleaned = stripCommentsAndStrings(rawLine, state);
      const trimmed = cleaned.trim();
      if (!trimmed) continue;

      // Function-like macro (valid at top level)
      const macroMatch = cleaned.match(MACRO_FN_RE);
      if (macroMatch) {
        const name = macroMatch[1]!;
        pushSym({
          name,
          qualifiedName: name,
          kind: "function",
          filePath: relativePath,
          startLine: lineNo,
          endLine: lineNo,
        });
        continue;
      }

      // Skip other preprocessor directives
      if (trimmed.startsWith("#")) continue;

      const openCount = (cleaned.match(/\{/g) ?? []).length;
      const closeCount = (cleaned.match(/\}/g) ?? []).length;

      // Typedef struct closing alias: `} curl_easy_cfg;`
      const aliasMatch = cleaned.match(TYPEDEF_ALIAS_RE);
      if (aliasMatch && braceDepth === 1) {
        const name = aliasMatch[1]!;
        pushSym({
          name,
          qualifiedName: name,
          kind: "type",
          filePath: relativePath,
          startLine: lineNo,
          endLine: lineNo,
        });
      }

      // Type declarations (`class Foo {`, `struct bar {`, `enum class Baz {`)
      const typeMatch = cleaned.match(CPP_TYPE_RE);
      if (typeMatch) {
        const kw = typeMatch[1]!;
        const name = typeMatch[2]!;
        if (!C_CONTROL_WORDS.has(name)) {
          pushSym({
            name,
            qualifiedName: name,
            kind: kw === "class" ? "class" : "type",
            filePath: relativePath,
            startLine: lineNo,
            endLine: lineNo,
          });
          if (kw === "class" || kw === "struct") {
            classStack.push({ name, depth: braceDepth + 1 });
          }
        }
        braceDepth = Math.max(0, braceDepth + openCount - closeCount);
        while (classStack.length > 0 && braceDepth < classStack[classStack.length - 1]!.depth) {
          classStack.pop();
        }
        continue;
      }

      // Function or method declarations/definitions (avoid matching local calls inside function bodies)
      const inClassTop = classStack.length > 0 && braceDepth === classStack[classStack.length - 1]!.depth;
      const nextTrim = (lines[i + 1] ?? "").trim();
      const braceIdx = cleaned.indexOf("{");
      const hasOpeningBrace = braceIdx !== -1 || nextTrim.startsWith("{");
      const isHeaderProto =
        (relativePath.endsWith(".h") || relativePath.endsWith(".hpp") || relativePath.endsWith(".hh")) &&
        braceIdx === -1 &&
        trimmed.endsWith(";");

      if ((braceDepth === 0 || inClassTop) && (hasOpeningBrace || isHeaderProto)) {
        // Slice before inline `{ ... }` body or trailing `;` for header prototypes.
        const candidate =
          braceIdx !== -1
            ? cleaned.slice(0, braceIdx)
            : isHeaderProto
              ? cleaned.replace(/;\s*$/, "")
              : cleaned;
        const fnMatch = candidate.match(C_FUNC_RE);
        if (fnMatch) {
          const rawName = fnMatch[1]!;
          const params = fnMatch[2] ?? "";
          if (!C_CONTROL_WORDS.has(rawName) && !rawName.startsWith("operator")) {
            if (rawName.includes("::")) {
              const parts = rawName.split("::");
              const bare = parts[parts.length - 1]!;
              const owner = parts.slice(0, -1).join(".");
              pushSym({
                name: bare,
                qualifiedName: `${owner}.${bare}`,
                kind: "method",
                filePath: relativePath,
                startLine: lineNo,
                endLine: lineNo,
                paramCount: countParams(params),
              });
            } else if (inClassTop) {
              const owner = classStack[classStack.length - 1]!.name;
              pushSym({
                name: rawName,
                qualifiedName: `${owner}.${rawName}`,
                kind: "method",
                filePath: relativePath,
                startLine: lineNo,
                endLine: lineNo,
                paramCount: countParams(params),
              });
            } else {
              pushSym({
                name: rawName,
                qualifiedName: rawName,
                kind: "function",
                filePath: relativePath,
                startLine: lineNo,
                endLine: lineNo,
                paramCount: countParams(params),
              });
            }
          }
        }
      }

      braceDepth = Math.max(0, braceDepth + openCount - closeCount);
      while (classStack.length > 0 && braceDepth < classStack[classStack.length - 1]!.depth) {
        classStack.pop();
      }
    }

    return symbols;
  }
}
