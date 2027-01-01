import type { LanguageAdapter, SymbolInfo } from "../types.js";

const SHELL_FUNCTION_RE =
  /^\s*(?:function\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\(\s*\))?|([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*\))\s*\{/;
const SHELL_FUNCTION_HEADER_RE =
  /^\s*(?:function\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\(\s*\))?|([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*\))\s*$/;
const SHELL_HEREDOC_RE = /(?<!<)<<-?(?!<)\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/;

/**
 * Strip single/double-quoted text, inline `#` comments, and `$(( ... ))` arithmetic
 * expansions so literals like `"cmd << EOF"` or `$((1 << shift_by))` never start a
 * false heredoc state that hides subsequent functions.
 */
function stripNonRedirectTokens(line: string): string {
  let out = "";
  let i = 0;
  let inSingle = false;
  let inDouble = false;

  while (i < line.length) {
    const ch = line[i]!;
    const next = line[i + 1];

    if (inSingle) {
      if (ch === "'") inSingle = false;
      i++;
      continue;
    }
    if (inDouble) {
      if (ch === "\\" && next !== undefined) {
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i++;
      continue;
    }
    if (ch === "\\" && next !== undefined) {
      out += "  ";
      i += 2;
      continue;
    }
    if (ch === "#") {
      break;
    }
    if (ch === "'") {
      inSingle = true;
      out += " ";
      i++;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += " ";
      i++;
      continue;
    }
    if (ch === "$" && next === "(" && line[i + 2] === "(") {
      let depth = 2;
      i += 3;
      while (i < line.length && depth > 0) {
        if (line[i] === "(") depth++;
        else if (line[i] === ")") depth--;
        i++;
      }
      out += " ";
      continue;
    }
    if (ch === "<" && next === "<" && line[i + 2] !== "<" && line[i - 1] !== "<") {
      // Preserve real unquoted heredoc redirections including quoted delimiters (`<<-'SQL'`).
      const tail = line.slice(i);
      const hm = tail.match(/^<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/);
      if (hm) {
        out += hm[0];
        i += hm[0].length;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Lightweight zero-native-dependency Shell / Bash symbol adapter (`.sh`, `.bash`).
 * Reads `function name {`, `function name() {`, POSIX `name() {`, and next-line-brace
 * `name()\n{`, while treating comments and real heredoc bodies as data.
 */
export class ShellAdapter implements LanguageAdapter {
  readonly name = "shell";
  readonly extensions = [".sh", ".bash"] as const;

  extractSymbols(content: string, relativePath: string): SymbolInfo[] {
    const lines = content.split(/\r?\n/);
    const symbols: SymbolInfo[] = [];
    let heredoc: string | null = null;

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i] ?? "";
      const trimmed = raw.trim();
      const lineNo = i + 1;

      // A heredoc body is data until its terminator, which `<<-` may indent.
      if (heredoc !== null) {
        if (trimmed === heredoc) heredoc = null;
        continue;
      }
      if (!trimmed || trimmed.startsWith("#")) continue;

      const funcMatch = raw.match(SHELL_FUNCTION_RE);
      if (funcMatch) {
        const name = funcMatch[1] ?? funcMatch[2]!;
        symbols.push({
          name,
          qualifiedName: name,
          kind: "function",
          filePath: relativePath,
          startLine: lineNo,
          endLine: lineNo,
        });
      } else {
        const headerMatch = raw.match(SHELL_FUNCTION_HEADER_RE);
        if (headerMatch) {
          for (let j = i + 1; j < lines.length; j++) {
            const nxt = (lines[j] ?? "").trim();
            if (!nxt || nxt.startsWith("#")) continue;
            if (nxt.startsWith("{")) {
              const name = headerMatch[1] ?? headerMatch[2]!;
              symbols.push({
                name,
                qualifiedName: name,
                kind: "function",
                filePath: relativePath,
                startLine: lineNo,
                endLine: lineNo,
              });
            }
            break;
          }
        }
      }

      const cleaned = stripNonRedirectTokens(raw);
      const heredocMatch = SHELL_HEREDOC_RE.exec(cleaned);
      if (heredocMatch) heredoc = heredocMatch[2]!;
    }

    return symbols;
  }
}
