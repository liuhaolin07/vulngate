import type { LanguageAdapter, SymbolInfo } from "../types.js";

const MODIFIERS =
  "(?:(?:private|protected|public|final|sealed|abstract|implicit|lazy|open|transparent|inline|override|case)(?:\\[[^\\]]*\\])?\\s+|@[A-Za-z_][\\w.]*(?:\\([^)]*\\))?\\s+)*";
const TYPE_RE = new RegExp(`^\\s*${MODIFIERS}(class|object|trait|enum)\\s+([A-Za-z_][\\w$]*)`);
const DEF_RE = new RegExp(
  `^\\s*${MODIFIERS}def\\s+(\`[^\`]+\`|[\\w$]+(?:_[!#%&*+\\-/:<=>?@\\\\^|~]+)?|[!#%&*+\\-/:<=>?@\\\\^|~]+)`,
);
const PACKAGE_BLOCK_RE = /^\s*package\s+[\w.]+\s*\{/;
// A line that starts like this continues the declaration above it
const CONTINUATION_RE = /^\s*(?:\{|extends\b|with\b|derives\b|=|:|\()/;

// Blank out `//` and nested block comments, and the contents of string, triple-quoted string and character
// literals, while keeping every line in place so line numbers stay correct.
function cleanScala(content: string): string[] {
  const lines: string[] = [];
  let current = "";
  let blockDepth = 0;
  let inTriple = false;
  let inString = false;
  let i = 0;

  while (i < content.length) {
    const ch = content[i]!;
    const next = content[i + 1];

    if (ch === "\r") {
      i++;
      continue;
    }
    if (ch === "\n") {
      lines.push(current);
      current = "";
      inString = false;
      i++;
      continue;
    }
    if (blockDepth > 0) {
      if (ch === "/" && next === "*") {
        blockDepth++;
        i += 2;
      } else if (ch === "*" && next === "/") {
        blockDepth--;
        if (blockDepth === 0) current += " ";
        i += 2;
      } else {
        i++;
      }
      continue;
    }
    if (inTriple) {
      if (ch === '"' && next === '"' && content[i + 2] === '"') {
        inTriple = false;
        current += '""';
        i += 3;
      } else {
        i++;
      }
      continue;
    }
    if (inString) {
      if (ch === "\\" && next !== undefined && next !== "\n") i += 2;
      else {
        if (ch === '"') {
          inString = false;
          current += ch;
        }
        i++;
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < content.length && content[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      blockDepth = 1;
      i += 2;
      continue;
    }
    if (ch === '"') {
      if (next === '"' && content[i + 2] === '"') {
        inTriple = true;
        current += '"';
        i += 3;
      } else {
        inString = true;
        current += ch;
        i++;
      }
      continue;
    }
    if (ch === "'") {
      // Character literal such as 'a', '\n' or '{'; a lone quote (symbol literal) is left alone
      const m = /^'(?:\\.|[^\\'])'/.exec(content.slice(i, i + 5));
      if (m) {
        current += "' '";
        i += m[0].length;
        continue;
      }
    }
    current += ch;
    i++;
  }
  lines.push(current);
  return lines;
}

function countParams(text: string): number {
  const open = text.indexOf("(");
  if (open === -1) return 0;
  let depth = 0;
  let count = 0;
  let sawToken = false;
  for (let i = open; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") {
      depth--;
      if (depth === 0) return sawToken ? count + 1 : 0;
    } else if (ch === "," && depth === 1) count++;
    else if (depth >= 1 && !/\s/.test(ch)) sawToken = true;
  }
  return 0;
}

/**
 * Symbol adapter for Scala (`.scala`, `.sc`): `class`, `case class`, `object`, `trait`, `enum` and `def`
 * declarations, qualified by brace depth (`Service.run`). Scala 3 bodies that use indentation instead of braces are
 * not scoped.
 */
export class ScalaAdapter implements LanguageAdapter {
  readonly name = "scala";
  readonly extensions = [".scala", ".sc"] as const;

  extractSymbols(content: string, relativePath: string): SymbolInfo[] {
    const lines = cleanScala(content);
    const symbols: SymbolInfo[] = [];
    // One entry per open brace. `scope` names a type body; `transparent` marks `package x {`
    const stack: { symbol: SymbolInfo | null; scope: string | null; transparent: boolean }[] = [];
    let pending: { symbol: SymbolInfo; scope: string | null; parens: number } | null = null;

    // Declarations are read at the top level, in a package block, or directly in a type body
    const canDeclare = (): boolean => {
      const top = stack[stack.length - 1];
      return !top || top.transparent || top.scope !== null;
    };
    const scopePrefix = (): string => {
      const names = stack.map((e) => e.scope).filter((s): s is string => s !== null);
      return names.length ? `${names.join(".")}.` : "";
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const lineNo = i + 1;

      if (!pending && canDeclare()) {
        const prefix = scopePrefix();
        const type = TYPE_RE.exec(line);
        const def = type ? null : DEF_RE.exec(line);
        if (type || def) {
          const name = (type ? type[2]! : def![1]!).replace(/^`|`$/g, "");
          const kind: SymbolInfo["kind"] = type
            ? type[1] === "trait"
              ? "interface"
              : type[1] === "enum"
                ? "type"
                : "class"
            : prefix
              ? "method"
              : "function";
          const symbol: SymbolInfo = {
            name,
            qualifiedName: `${prefix}${name}`,
            kind,
            filePath: relativePath,
            startLine: lineNo,
            endLine: lineNo,
          };
          if (def) symbol.paramCount = countParams(lines.slice(i, i + 20).join(" ").slice(line.indexOf("def")));
          symbols.push(symbol);
          pending = { symbol, scope: type ? name : null, parens: 0 };
        }
      }

      const packageBlock = !pending && PACKAGE_BLOCK_RE.test(line);
      for (const ch of line) {
        if (ch === "(") {
          if (pending) pending.parens++;
        } else if (ch === ")") {
          if (pending) pending.parens--;
        } else if (ch === "{") {
          if (pending && pending.parens <= 0) {
            stack.push({ symbol: pending.symbol, scope: pending.scope, transparent: false });
            pending = null;
          } else if (!pending || pending.parens > 0) {
            stack.push({ symbol: null, scope: null, transparent: packageBlock });
          }
        } else if (ch === "}") {
          const entry = stack.pop();
          if (entry?.symbol) entry.symbol.endLine = lineNo;
        }
      }

      // A declaration with no body ends with its line, unless the next line continues it
      if (pending && pending.parens <= 0) {
        const trimmed = line.trim();
        let j = i + 1;
        while (j < lines.length && !lines[j]!.trim()) j++;
        const following = lines[j] ?? "";
        const continues =
          /[=,:({]\s*$|\b(?:extends|with|derives)\s*$/.test(trimmed) && !/:\s*$/.test(trimmed)
            ? true
            : CONTINUATION_RE.test(following) && following.trim() !== "";
        if (!continues) {
          pending.symbol.endLine = lineNo;
          pending = null;
        }
      }
    }

    // Declarations that never close (truncated file) end on the last line
    for (const entry of stack) if (entry.symbol) entry.symbol.endLine = lines.length;
    const open = pending as { symbol: SymbolInfo } | null;
    if (open) open.symbol.endLine = lines.length;
    return symbols;
  }
}
