import type { LanguageAdapter, SymbolInfo } from "../types.js";

const KOTLIN_TYPE_RE =
  /^(?:(?:public|private|protected|internal|open|final|abstract|sealed|data|enum|annotation|inner|value|expect|actual|companion|fun)\s+)*(class|interface|object)\s+([A-Za-z_][A-Za-z0-9_]*)\b/;
const KOTLIN_FUN_RE =
  /^(?:(?:public|private|protected|internal|open|final|abstract|override|suspend|inline|tailrec|operator|infix|external|expect|actual|crossinline|noinline)\s+)*fun\s+(?:<[^>]+>\s+)?(?:[A-Za-z_][A-Za-z0-9_.<>?]*\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/;
const LEADING_ANNOTATION_RE =
  /^@[A-Za-z_][A-Za-z0-9_.]*(?::[A-Za-z_][A-Za-z0-9_.]*)?(?:\s*\([^()]*\))?\s*/;

function stripCommentsAndStrings(content: string): string[] {
  const lines: string[] = [];
  let current = "";
  let i = 0;
  let blockCommentDepth = 0;
  let inRawString = false;
  let inString = false;
  let inChar = false;

  while (i < content.length) {
    const ch = content[i]!;
    const next = content[i + 1];

    if (ch === "\n") {
      lines.push(current);
      current = "";
      inString = false;
      inChar = false;
      i++;
      continue;
    }

    if (blockCommentDepth > 0) {
      if (ch === "/" && next === "*") {
        blockCommentDepth++;
        i += 2;
      } else if (ch === "*" && next === "/") {
        blockCommentDepth--;
        if (blockCommentDepth === 0) current += " ";
        i += 2;
      } else {
        i++;
      }
      continue;
    }

    if (inRawString) {
      if (ch === '"' && next === '"' && content[i + 2] === '"') {
        inRawString = false;
        current += " ";
        i += 3;
      } else {
        i++;
      }
      continue;
    }

    if (inString) {
      if (ch === "\\" && next !== undefined && next !== "\n") {
        i += 2;
      } else {
        if (ch === '"') {
          inString = false;
          current += " ";
        }
        i++;
      }
      continue;
    }

    if (inChar) {
      if (ch === "\\" && next !== undefined && next !== "\n") {
        i += 2;
      } else {
        if (ch === "'") {
          inChar = false;
          current += " ";
        }
        i++;
      }
      continue;
    }

    if (ch === "/" && next === "/") {
      while (i < content.length && content[i] !== "\n") i++;
    } else if (ch === "/" && next === "*") {
      blockCommentDepth = 1;
      i += 2;
    } else if (ch === '"' && next === '"' && content[i + 2] === '"') {
      inRawString = true;
      i += 3;
    } else if (ch === '"') {
      inString = true;
      i++;
    } else if (ch === "'") {
      inChar = true;
      i++;
    } else {
      current += ch;
      i++;
    }
  }

  lines.push(current);
  return lines;
}

function countChar(text: string, target: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === target) count++;
  }
  return count;
}

function stripLeadingAnnotations(trimmed: string): string {
  let text = trimmed;
  let match = text.match(LEADING_ANNOTATION_RE);
  while (match) {
    text = text.slice(match[0].length).trimStart();
    match = text.match(LEADING_ANNOTATION_RE);
  }
  return text;
}

/**
 * Lightweight zero-native-dependency Kotlin symbol adapter (`.kt`, `.kts`).
 * Extracts classes, data/sealed/enum classes, objects, interfaces, and `fun`/`suspend fun` declarations.
 */
export class KotlinAdapter implements LanguageAdapter {
  readonly name = "kotlin";
  readonly extensions = [".kt", ".kts"] as const;

  extractSymbols(content: string, relativePath: string): SymbolInfo[] {
    if (!content.trim()) return [];

    const lines = stripCommentsAndStrings(content);
    const symbols: SymbolInfo[] = [];
    const typeStack: Array<{ name: string; depth: number; opened: boolean }> = [];
    let braceDepth = 0;

    for (let i = 0; i < lines.length; i++) {
      const cleaned = lines[i]!;
      const lineNo = i + 1;
      const declText = stripLeadingAnnotations(cleaned.trim());

      if (declText) {
        const typeMatch = declText.match(KOTLIN_TYPE_RE);
        if (typeMatch) {
          while (typeStack.length > 0 && !typeStack[typeStack.length - 1]!.opened) {
            typeStack.pop();
          }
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
          if (!declText.endsWith(";")) {
            typeStack.push({ name, depth: braceDepth + 1, opened: false });
          }
        } else {
          const funMatch = declText.match(KOTLIN_FUN_RE);
          if (funMatch) {
            while (typeStack.length > 0 && !typeStack[typeStack.length - 1]!.opened) {
              typeStack.pop();
            }
            const name = funMatch[1]!;
            const owner = typeStack.length > 0 ? typeStack[typeStack.length - 1]!.name : null;
            symbols.push({
              name,
              qualifiedName: owner ? `${owner}.${name}` : name,
              kind: owner ? "method" : "function",
              filePath: relativePath,
              startLine: lineNo,
              endLine: lineNo,
            });
          }
        }
      }

      braceDepth = Math.max(
        0,
        braceDepth + countChar(cleaned, "{") - countChar(cleaned, "}"),
      );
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
