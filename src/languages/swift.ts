import type { LanguageAdapter, SymbolInfo } from "../types.js";

const SWIFT_TYPE_RE =
  /^\s*(?:@[A-Za-z_][A-Za-z0-9_]*(?:\([^)]*\))?\s+)*(?:(?:public|private|fileprivate|internal|open|package|final|indirect|nonisolated|distributed|isolated)\s+)*(class|struct|actor|enum|protocol|extension)\s+(?!(?:func|var|let|subscript|init|deinit|static|final|override|private|public|internal|open|fileprivate)\b)((?:`[^`]+`|[A-Za-z_][A-Za-z0-9_]*)(?:\.(?:`[^`]+`|[A-Za-z_][A-Za-z0-9_]*))*)/;
const SWIFT_FUNC_RE =
  /^\s*(?:@[A-Za-z_][A-Za-z0-9_]*(?:\([^)]*\))?\s+)*(?:(?:public|private|fileprivate|internal|open|package|static|class|final|override|mutating|nonmutating|convenience|required|nonisolated|distributed|isolated|dynamic|borrowing|consuming)\s+)*func\s+(?:`([^`]+)`|([A-Za-z_][A-Za-z0-9_]*))/;

interface Frame {
  kind: "code" | "string" | "regex";
  /** True for a `\( ... )` interpolation expression inside a string. */
  interp: boolean;
  blockDepth: number;
  lineComment: boolean;
  parenDepth: number;
  hashes: number;
  triple: boolean;
  multiline: boolean;
  inClass: boolean;
  regexComment: boolean;
}

function codeFrame(interp = false): Frame {
  return {
    kind: "code",
    interp,
    blockDepth: 0,
    lineComment: false,
    parenDepth: interp ? 1 : 0,
    hashes: 0,
    triple: false,
    multiline: false,
    inClass: false,
    regexComment: false,
  };
}

/** True when a `/` at this code position starts a regex literal, not division. */
function canStartRegex(prefix: string): boolean {
  const trimmed = prefix.trimEnd();
  if (trimmed === "") return true;
  const last = trimmed[trimmed.length - 1]!;
  if ("=(,:[{;!&|?~^+-*%<>".includes(last)) return true;
  return /\b(?:return|try|await|case|in|where|throw|yield)$/.test(trimmed);
}

/**
 * Scans the whole file once, preserving code and braces per line while removing
 * comments and string/regex literal contents. String interpolations, nested
 * literals and block comments inside interpolations persist across lines.
 */
function cleanSource(content: string): string[] {
  const text = content.replace(/\r\n?/g, "\n");
  const lines: string[] = [""];
  let current = "";
  const stack: Frame[] = [codeFrame()];
  let i = 0;

  const pushChar = (ch: string) => {
    current += ch;
  };
  const hide = () => {
    current += " ";
  };

  while (i < text.length) {
    const top = stack[stack.length - 1]!;
    const ch = text[i]!;

    if (ch === "\n") {
      lines[lines.length - 1] = current;
      current = "";
      lines.push("");
      i++;
      if (top.kind === "code") top.lineComment = false;
      if (top.kind === "string" && !top.multiline) stack.pop();
      continue;
    }

    if (top.kind === "string") {
      const esc = "\\" + "#".repeat(top.hashes);
      if (text.startsWith(esc, i)) {
        const next = text[i + esc.length];
        if (next === "(") {
          stack.push(codeFrame(true));
          i += esc.length + 1;
          continue;
        }
        if (next === "\n") {
          i += esc.length;
          continue;
        }
        i += esc.length + (next === undefined ? 0 : 1);
        continue;
      }
      const close = (top.triple ? '"""' : '"') + "#".repeat(top.hashes);
      if (text.startsWith(close, i)) {
        stack.pop();
        i += close.length;
        hide();
        continue;
      }
      i++;
      continue;
    }

    if (top.kind === "regex") {
      if (top.regexComment) {
        if (ch === ")") top.regexComment = false;
        i++;
        continue;
      }
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (!top.inClass && ch === "(" && text.startsWith("(?#", i)) {
        top.regexComment = true;
        i += 3;
        continue;
      }
      if (
        !top.inClass &&
        top.hashes > 0 &&
        ch === "#" &&
        (i === 0 || /\s/.test(text[i - 1] ?? ""))
      ) {
        while (i < text.length && text[i] !== "\n") i++;
        continue;
      }
      if (top.inClass) {
        if (ch === "]") top.inClass = false;
        i++;
        continue;
      }
      if (ch === "[") {
        top.inClass = true;
        i++;
        continue;
      }
      const close = "/" + "#".repeat(top.hashes);
      if (text.startsWith(close, i)) {
        stack.pop();
        i += close.length;
        hide();
        continue;
      }
      i++;
      continue;
    }

    // code or interpolation-expression frame
    if (top.lineComment) {
      i++;
      continue;
    }
    if (top.blockDepth > 0) {
      if (text.startsWith("/*", i)) {
        top.blockDepth++;
        i += 2;
      } else if (text.startsWith("*/", i)) {
        top.blockDepth--;
        i += 2;
      } else {
        i++;
      }
      continue;
    }
    if (text.startsWith("//", i)) {
      top.lineComment = true;
      i += 2;
      continue;
    }
    if (text.startsWith("/*", i)) {
      top.blockDepth = 1;
      i += 2;
      continue;
    }
    if (ch === "#") {
      let j = i;
      while (text[j] === "#") j++;
      const hashes = j - i;
      if (text.startsWith('"""', j)) {
        stack.push({
          ...codeFrame(),
          kind: "string",
          hashes,
          triple: true,
          multiline: true,
        });
        i = j + 3;
        if (!top.interp) hide();
        continue;
      }
      if (text[j] === '"') {
        stack.push({
          ...codeFrame(),
          kind: "string",
          hashes,
          triple: false,
          multiline: false,
        });
        i = j + 1;
        if (!top.interp) hide();
        continue;
      }
      if (text[j] === "/") {
        stack.push({
          ...codeFrame(),
          kind: "regex",
          hashes,
        });
        i = j + 1;
        if (!top.interp) hide();
        continue;
      }
      if (top.interp) {
        i++;
      } else {
        pushChar(ch);
        i++;
      }
      continue;
    }
    if (ch === "/" && canStartRegex(current)) {
      stack.push({
        ...codeFrame(),
        kind: "regex",
      });
      i++;
      if (!top.interp) hide();
      continue;
    }
    if (ch === '"') {
      if (text.startsWith('"""', i)) {
        stack.push({
          ...codeFrame(),
          kind: "string",
          triple: true,
          multiline: true,
        });
        i += 3;
      } else {
        stack.push({
          ...codeFrame(),
          kind: "string",
          triple: false,
          multiline: false,
        });
        i++;
      }
      if (!top.interp) hide();
      continue;
    }
    if (top.interp) {
      if (ch === "(") {
        top.parenDepth++;
      } else if (ch === ")") {
        top.parenDepth--;
        if (top.parenDepth === 0) {
          stack.pop();
          i++;
          continue;
        }
      }
      i++;
      continue;
    }
    pushChar(ch);
    i++;
  }
  lines[lines.length - 1] = current;
  return lines;
}

/**
 * Lightweight zero-native-dependency Swift symbol adapter (`.swift`).
 * Extracts classes, structs, actors, enums, protocols, and functions/methods
 * (including `extension` members), skipping nested block comments, single-line,
 * multiline, raw, and interpolated string literals, and extended regex literals.
 */
export class SwiftAdapter implements LanguageAdapter {
  readonly name = "swift";
  readonly extensions = [".swift"] as const;

  extractSymbols(content: string, relativePath: string): SymbolInfo[] {
    const lines = cleanSource(content);
    const symbols: SymbolInfo[] = [];
    const typeStack: Array<{ name: string; depth: number; opened: boolean }> =
      [];
    let braceDepth = 0;

    const handleSegment = (segment: string, lineNo: number) => {
      const trimmed = segment.trim();
      if (!trimmed || trimmed.startsWith("#")) return;

      const fnMatch = trimmed.match(SWIFT_FUNC_RE);
      if (fnMatch) {
        const name = fnMatch[1] ?? fnMatch[2]!;
        const owner = typeStack[typeStack.length - 1];
        if (owner) {
          if (braceDepth !== owner.depth) return;
          symbols.push({
            name,
            qualifiedName: `${owner.name}.${name}`,
            kind: "method",
            filePath: relativePath,
            startLine: lineNo,
            endLine: lineNo,
          });
        } else if (braceDepth === 0) {
          symbols.push({
            name,
            qualifiedName: name,
            kind: "function",
            filePath: relativePath,
            startLine: lineNo,
            endLine: lineNo,
          });
        }
        return;
      }

      const typeMatch = trimmed.match(SWIFT_TYPE_RE);
      if (typeMatch) {
        const kw = typeMatch[1]!;
        const rawName = typeMatch[2]!;
        const name = rawName
          .split(".")
          .map((part) =>
            part.startsWith("`") && part.endsWith("`")
              ? part.slice(1, -1)
              : part,
          )
          .join(".");
        if (kw !== "extension") {
          symbols.push({
            name,
            qualifiedName: name,
            kind: kw === "protocol" ? "interface" : "class",
            filePath: relativePath,
            startLine: lineNo,
            endLine: lineNo,
          });
        }
        typeStack.push({ name, depth: braceDepth + 1, opened: false });
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const lineNo = i + 1;
      const cleaned = lines[i] ?? "";
      let segment = "";

      for (const ch of cleaned) {
        if (ch === "{" || ch === "}" || ch === ";") {
          handleSegment(segment, lineNo);
          segment = "";
          if (ch === "{") {
            braceDepth++;
            for (const entry of typeStack) {
              if (!entry.opened && braceDepth >= entry.depth)
                entry.opened = true;
            }
          } else if (ch === "}") {
            braceDepth--;
            while (typeStack.length > 0) {
              const top = typeStack[typeStack.length - 1]!;
              if (top.opened && braceDepth < top.depth) typeStack.pop();
              else break;
            }
          }
        } else {
          segment += ch;
        }
      }
      handleSegment(segment, lineNo);
    }

    return symbols;
  }
}
