import type { LanguageAdapter, SymbolInfo } from "../types.js";

const RUBY_MODULE_CLASS_RE = /^\s*(module|class)\s+([A-Z][A-Za-z0-9_]*(?:::[A-Z][A-Za-z0-9_]*)*)\b/;
const RUBY_DEF_RE = /^\s*def\s+(?:self\.|[A-Z][A-Za-z0-9_]*\.)?([A-Za-z_][A-Za-z0-9_]*[!?=]?)(?![A-Za-z0-9_])/;
const RUBY_BLOCK_OPEN_RE =
  /^\s*(?:if|unless|case|while|until|for|begin|def|class|module)\b|\bdo(?:\s*\|[^|]*\|)?\s*$/;
const RUBY_END_RE = /^\s*end\b/;

/**
 * Lightweight zero-native-dependency Ruby symbol adapter (`.rb`).
 * Tracks nested `module`/`class`/`def`/control blocks so `end` pops the right scope.
 */
export class RubyAdapter implements LanguageAdapter {
  readonly name = "ruby";
  readonly extensions = [".rb"] as const;

  extractSymbols(content: string, relativePath: string): SymbolInfo[] {
    const lines = content.split(/\r?\n/);
    const symbols: SymbolInfo[] = [];
    const blockStack: Array<{ kind: "type" | "other"; name?: string }> = [];
    let inPodDoc = false;

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i] ?? "";
      const trimmed = raw.trim();
      const lineNo = i + 1;

      if (trimmed.startsWith("=begin")) {
        inPodDoc = true;
        continue;
      }
      if (inPodDoc) {
        if (trimmed.startsWith("=end")) inPodDoc = false;
        continue;
      }
      if (!trimmed || trimmed.startsWith("#")) continue;

      // Single-line `def foo; end` or `class Foo; end` should not stay pushed on the stack.
      const isSingleLineClosed = /;\s*end\b/.test(trimmed);

      const typeMatch = raw.match(RUBY_MODULE_CLASS_RE);
      if (typeMatch) {
        const name = typeMatch[2]!.replace(/::/g, ".");
        const parent = [...blockStack].reverse().find((b) => b.kind === "type" && b.name)?.name;
        const qualifiedName = parent ? `${parent}.${name}` : name;
        symbols.push({
          name: name.split(".").pop()!,
          qualifiedName,
          kind: "class",
          filePath: relativePath,
          startLine: lineNo,
          endLine: lineNo,
        });
        if (!isSingleLineClosed) {
          blockStack.push({ kind: "type", name: qualifiedName });
        }
        continue;
      }

      const defMatch = raw.match(RUBY_DEF_RE);
      if (defMatch) {
        const name = defMatch[1]!;
        const owner = [...blockStack].reverse().find((b) => b.kind === "type" && b.name)?.name;
        symbols.push({
          name,
          qualifiedName: owner ? `${owner}.${name}` : name,
          kind: owner ? "method" : "function",
          filePath: relativePath,
          startLine: lineNo,
          endLine: lineNo,
        });
        if (!isSingleLineClosed) {
          blockStack.push({ kind: "other" });
        }
        continue;
      }

      if (RUBY_END_RE.test(raw)) {
        blockStack.pop();
        continue;
      }

      // Skip trailing single-line modifier `if` / `unless` / `while` (not at start of line).
      if (!isSingleLineClosed && RUBY_BLOCK_OPEN_RE.test(raw)) {
        blockStack.push({ kind: "other" });
      }
    }

    return symbols;
  }
}
