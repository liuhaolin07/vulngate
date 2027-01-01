import type { LanguageAdapter, SymbolInfo } from "../types.js";

const SHELL_FUNCTION_RE =
  /^\s*(?:function\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\(\s*\))?|([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*\))\s*\{/;
const SHELL_HEREDOC_RE = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/;

/**
 * Lightweight zero-native-dependency Shell / Bash symbol adapter (`.sh`, `.bash`).
 * Reads `function name {`, `function name() {` and the POSIX `name() {`, and
 * treats comments and heredoc bodies as data.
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
      }

      const heredocMatch = SHELL_HEREDOC_RE.exec(raw);
      if (heredocMatch) heredoc = heredocMatch[2]!;
    }

    return symbols;
  }
}
