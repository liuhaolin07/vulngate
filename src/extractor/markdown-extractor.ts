import type { DependencyClaim, ExtractedClaims, LineClaim, SnippetClaim } from "../types.js";

const FENCED_BLOCK_RE = /```([^\r\n`]*)\r?\n([\s\S]*?)```/g;
const POC_HEADING_RE = /^#{1,4}\s+(?:poc|proof\s+of\s+concept|repro(?:duction|duce)?|steps\s+to\s+reproduce|exploit|impact|mitigation|workarounds?|references?)\b/im;

// Curated real source/config/doc file extensions — longest variants first so `.cs`/`.tsx`/`.kts` never truncate to `.c`/`.ts`/`.kt`.
const KNOWN_EXTS =
  "(?:tsx|ts|mts|cts|jsx|js|tf|mjs|cjs|pyi|py|go|rs|java|kts|kt|scala|cpp|cxx|cc|hpp|cs|c|h|php|rb|swift|dart|exs|ex|lua|bash|zsh|sh|ps1|sol|sql|jsonc|json|ya?ml|toml|xml|xhtml|html?|css|scss|sc|less|markdown|md|txt|env|lock|props|gradle|cfg|ini|conf|proto|graphql|gql|vue|svelte|ets|dockerfile|mk)";

const FILE_LINE_RE = new RegExp(
  `(?<![A-Za-z0-9_/@.-])([A-Za-z0-9_.-]+(?:\\/[A-Za-z0-9_.@\\-[\\]]+)+\\.${KNOWN_EXTS})(?:(?::|#L)(\\d+)(?:(?:-|-#L)(\\d+))?)?(?![A-Za-z0-9_/-])`,
  "gi",
);

const ROOT_FILE_RE = new RegExp(
  "`([A-Za-z0-9_.-]+\\." + KNOWN_EXTS + ")(?::(\\d+)(?:-(\\d+))?)?`",
  "gi",
);

// GitHub / GitLab / Gitee blob permalink extractor: https://github.com/org/repo/blob/<ref>/path/file.ts#L10-L20
const BLOB_URL_RE = new RegExp(
  `https?:\\/\\/(?:github\\.com|gitlab\\.com|gitee\\.com|gitcode\\.com)\\/[^/\\s]+\\/[^/\\s]+\\/(?:blob|tree)\\/[^/\\s]+\\/([A-Za-z0-9_./\\-[\\]]+\\.${KNOWN_EXTS})(?:#L(\\d+)(?:-L?(\\d+))?)?(?![A-Za-z0-9_/-])`,
  "gi",
);

// JS/TS stack trace: `at verifyToken (src/auth.ts:42:10)` and Python trace: `File "app/auth.py", line 42, in verify_jwt`
const JS_STACK_RE = new RegExp(
  `\\bat\\s+([A-Za-z_$][A-Za-z0-9_$.]*)\\s+\\(([A-Za-z0-9_./\\-]+\\.${KNOWN_EXTS}):(\\d+)(?::\\d+)?\\)`,
  "g",
);
const PY_STACK_RE = /File\s+"([^"\r\n]+\.py)",\s+line\s+(\d+),\s+in\s+([A-Za-z_][A-Za-z0-9_]*)/g;

// Backticked calls including arguments: `validator('json')`, `extractArchiveSafe(a, b)`, `stream.onAbort()`, `AuthService::verifyToken()`
const BACKTICK_CALL_RE =
  /`([A-Za-z_][A-Za-z0-9_]*(?:(?:\.|::|#)[A-Za-z_][A-Za-z0-9_]*[?!]?){0,3})\([^)\r\n]{0,60}\)`/g;

// Unmistakably code-qualified backticked symbols common in real GHSAs (Ruby `Rack::Directory#get`, PHP `GuzzleHttp\Client`).
const QUALIFIED_BACKTICK_SYM_RE =
  /`([A-Za-z_][A-Za-z0-9_]*(?:(?:::|\\)[A-Za-z_][A-Za-z0-9_]*)+(?:#[A-Za-z_][A-Za-z0-9_]*[?!]?)?|[A-Z][A-Za-z0-9_]*#[A-Za-z_][A-Za-z0-9_]*[?!]?)`/g;

// Prose keyword + backticked symbol OR unmistakably code-shaped identifier (camelCase/snake_case/dotted/::/parens).
const PROSE_BACKTICK_SYM_RE =
  /\b(?:function|method|handler|class|endpoint|symbol|helper|resource|module|contract|modifier|trait|defines|declares|exports)\s+`([A-Za-z_][A-Za-z0-9_]{2,}(?:(?:\.|::|#|\\)[A-Za-z_][A-Za-z0-9_]{2,}[?!]?){0,3})(?:\([^)\r\n]{0,40}\))?`/gi;
const PROSE_CODE_SHAPE_SYM_RE =
  /\b(?:function|method|handler|class|endpoint|symbol|resource|module|contract|modifier|trait)\s+([A-Za-z_][A-Za-z0-9_]*(?:(?:\.|::)[A-Za-z_][A-Za-z0-9_]*)?\(\)|[a-z][a-z0-9]*_[a-z0-9_]+|[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*|[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*)\b/g;

// Package version claims — supports npm `@scope/pkg`, NuGet PascalCase (`Newtonsoft.Json`), Composer `vendor/pkg`, Go `host/org/repo`, and sentence-ending dots (`tar@6.1.0.`).
const PKG_AT_VER_RE =
  /(?:`|(?<![A-Za-z0-9_./-]))((?:@[A-Za-z0-9][A-Za-z0-9._-]*\/|(?:[A-Za-z0-9][A-Za-z0-9._-]*\/){1,2})?[A-Za-z][A-Za-z0-9._-]{1,60})@v?(\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9.-]+)?)(?:`|(?![A-Za-z0-9_-]|\.\d))/g;
const PKG_WORD_VER_RE =
  /\b(?:package|dependency|library|module)\s+`?((?:@[a-z0-9][a-z0-9._-]*\/|(?:[a-z0-9][a-z0-9._-]*\/){1,2})?[a-z][a-z0-9._-]{1,50})`?\s+(?:version|v)\s*`?v?(\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9.-]+)?)`?(?![A-Za-z0-9_-]|\.\d)/gi;

const CVE_RE = /\bCVE-\d{4}-\d{4,7}\b/gi;
const CWE_RE = /\bCWE-\d{1,4}\b/gi;

const IGNORED_PATH_PREFIXES = ["http://", "https://", "mailto:"];

const IGNORED_SYMBOL_WORDS = new Set([
  "main",
  "init",
  "test",
  "true",
  "false",
  "null",
  "none",
  "return",
  "import",
  "export",
  "async",
  "await",
  "const",
  "print",
  "console",
  "require",
  "curl",
  "bash",
  "sh",
  "node",
  "python",
  "npm",
  "pip",
  "git",
  // Common language builtins, stdlib sinks, and runtime primitives
  "eval",
  "exec",
  "execsync",
  "execfile",
  "spawn",
  "spawnsync",
  "system",
  "popen",
  "open",
  "read",
  "write",
  "fetch",
  "loads",
  "dumps",
  "parse",
  "stringify",
  "join",
  "resolve",
  "decode",
  "encode",
  "format",
  "sprintf",
  "printf",
  "strcpy",
  "memcpy",
  "malloc",
  "free",
  "query",
  "send",
  "redirect",
  "tostring",
  "valueof",
  "hasownproperty",
  // Common PHP / Python / Ruby stdlib functions
  "parse_url",
  "getenv",
  "ini_get",
  "preg_match",
  "strlen",
  "strpos",
  "substr",
  "explode",
  "implode",
  "array_merge",
  "json_decode",
  "json_encode",
  "urlencode",
  "urldecode",
  "htmlspecialchars",
  "strip_tags",
  "base64_decode",
  "base64_encode",
  "expand_path",
  "realpath",
  "basename",
  "dirname",
  "getattr",
  "setattr",
  "hasattr",
  "isinstance",
  "issubclass",
  "len",
  "range",
  "str",
  "int",
  "dict",
  "list",
  "set",
  "tuple",
  "bytes",
]);

const BUILTIN_OWNER_PREFIXES = new Set([
  "object",
  "array",
  "string",
  "number",
  "boolean",
  "symbol",
  "json",
  "math",
  "date",
  "regexp",
  "promise",
  "console",
  "window",
  "document",
  "xmlhttprequest",
  "fs",
  "path",
  "os",
  "sys",
  "re",
  "http",
  "https",
  "urllib",
  "subprocess",
  "child_process",
  // Python stdlib modules
  "codecs",
  "encoding",
  "hashlib",
  "base64",
  "pathlib",
  "socket",
  "ssl",
  "tempfile",
  "shutil",
  "itertools",
  "functools",
  "collections",
  "typing",
  "asyncio",
  "threading",
  "multiprocessing",
]);

// Owners that often refer to stdlib/Web APIs BUT can also be real user-defined classes (e.g. `class Headers` in C#).
// Verifiers skip these only when the repository itself does NOT define the owner type/class.
const AMBIGUOUS_OWNER_PREFIXES = new Set([
  "url",
  "headers",
  "request",
  "response",
  "buffer",
  "process",
  "error",
  "file",
  "dir",
  "io",
  "uri",
  "net",
  "yaml",
  "xml",
  "time",
  "datetime",
]);

export function isAmbiguousBuiltinOwner(sym: string): boolean {
  if (!sym.includes(".")) return false;
  const owner = sym.split(".")[0]!.toLowerCase();
  return AMBIGUOUS_OWNER_PREFIXES.has(owner);
}

function normalizePath(raw: string): string {
  return raw.replace(/\\/g, "/").replace(/^\.\//, "");
}

function looksLikeUrl(fullText: string, index: number): boolean {
  const prefix = fullText.slice(Math.max(0, index - 12), index).toLowerCase();
  return IGNORED_PATH_PREFIXES.some((p) => prefix.includes(p)) || prefix.endsWith("://");
}

const STDLIB_DOTTED_METHODS = new Set([
  "startswith",
  "endswith",
  "includes",
  "indexof",
  "lastindexof",
  "replace",
  "replaceall",
  "split",
  "slice",
  "substr",
  "substring",
  "trim",
  "trimstart",
  "trimend",
  "tolowercase",
  "touppercase",
  "match",
  "matchall",
  "search",
  "push",
  "pop",
  "shift",
  "unshift",
  "map",
  "filter",
  "reduce",
  "foreach",
  "find",
  "some",
  "every",
  "concat",
  "append",
  "extend",
  "keys",
  "values",
  "entries",
  "get",
  "set",
  "has",
  "delete",
  "add",
  "clear",
  "close",
  "strip",
  "lstrip",
  "rstrip",
  "lower",
  "upper",
  "items",
  "use",
  "listen",
]);

function isIgnoredSymbol(sym: string): boolean {
  const cleaned = sym.replace(/\(\)$/, "").trim();
  if (cleaned.length < 3) return true;
  const lower = cleaned.toLowerCase();
  if (IGNORED_SYMBOL_WORDS.has(lower)) return true;
  if (cleaned.includes(".")) {
    const parts = cleaned.split(".");
    const owner = parts[0]!.toLowerCase();
    const member = parts[parts.length - 1]!.toLowerCase();
    if (BUILTIN_OWNER_PREFIXES.has(owner)) return true;
    if (parts.length === 2 && STDLIB_DOTTED_METHODS.has(member)) return true;
  }
  return false;
}

function normalizeDiffBlock(code: string, lang?: string): string {
  if (lang !== "diff" && lang !== "patch") return code;
  const kept: string[] = [];
  for (const line of code.split(/\r?\n/)) {
    if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("@@")) continue;
    if (line.startsWith("+")) continue; // Added patch line is not yet in vulnerable HEAD
    if (line.startsWith("-") || line.startsWith(" ")) kept.push(line.slice(1));
    else kept.push(line);
  }
  return kept.join("\n").trim();
}

function looksLikeCodeLine(code: string): boolean {
  const trimmed = code.trim();
  if (trimmed.length < 16) return false;
  return (
    /[{};()=>[\]=:]/.test(trimmed) ||
    /\b(def|class|function|const|let|var|func|fn|pub|public|private|return|import|if|for)\b/.test(trimmed)
  );
}

export function extractClaimsFromMarkdown(markdown: string): ExtractedClaims {
  const filePaths = new Set<string>();
  const lineRefs: LineClaim[] = [];
  const lineRefKeys = new Set<string>();
  const symbols = new Set<string>();
  const symbolBindings: Record<string, string[]> = {};
  const snippets: SnippetClaim[] = [];
  const dependencies: DependencyClaim[] = [];
  const depKeys = new Set<string>();
  const cveIds = new Set<string>();
  const cweIds = new Set<string>();

  const addLineRef = (p: string, startLine: number, endLine?: number): void => {
    const key = `${p}:${startLine}-${endLine ?? ""}`;
    if (!lineRefKeys.has(key)) {
      lineRefKeys.add(key);
      lineRefs.push({ path: p, startLine, endLine });
    }
  };

  const addSymbol = (raw: string): void => {
    const cleaned = raw.replace(/\(\)$/, "").replace(/::|#|\\/g, ".").trim();
    if (!isIgnoredSymbol(cleaned)) {
      symbols.add(cleaned);
    }
  };

  // 1. Extract GitHub/GitLab/Gitee blob permalink references first
  for (const m of markdown.matchAll(BLOB_URL_RE)) {
    const p = normalizePath(m[1]!);
    filePaths.add(p);
    if (m[2]) {
      addLineRef(p, Number.parseInt(m[2], 10), m[3] ? Number.parseInt(m[3], 10) : undefined);
    }
  }

  // 2. Extract stack traces (JS/TS and Python) anywhere in report
  for (const m of markdown.matchAll(JS_STACK_RE)) {
    addSymbol(m[1]!);
    const p = normalizePath(m[2]!);
    filePaths.add(p);
    addLineRef(p, Number.parseInt(m[3]!, 10));
  }
  for (const m of markdown.matchAll(PY_STACK_RE)) {
    const p = normalizePath(m[1]!);
    filePaths.add(p);
    addLineRef(p, Number.parseInt(m[2]!, 10));
    if (m[3] && m[3] !== "<module>") addSymbol(m[3]);
  }

  // 3. Extract fenced code blocks & separate prose
  const proseSegments: string[] = [];
  let cursor = 0;
  let lastPathMention: string | undefined;
  let lastLineMention: number | undefined;

  for (const match of markdown.matchAll(FENCED_BLOCK_RE)) {
    const startIdx = match.index ?? 0;
    const before = markdown.slice(cursor, startIdx);
    proseSegments.push(before);

    const headingSplit = before.split(/^(?=#{1,4}\s+)/m);
    const sameSectionBefore = headingSplit[headingSplit.length - 1] ?? before;
    const isNonSourceSection = POC_HEADING_RE.test(sameSectionBefore) || POC_HEADING_RE.test(before.slice(-260));
    const nearBefore = (isNonSourceSection ? sameSectionBefore : before).slice(-260);
    let nearPath: string | undefined;
    let nearLine: number | undefined;
    if (!POC_HEADING_RE.test(sameSectionBefore)) {
      for (const bm of nearBefore.matchAll(BLOB_URL_RE)) {
        nearPath = normalizePath(bm[1]!);
        nearLine = bm[2] ? Number.parseInt(bm[2], 10) : undefined;
      }
      for (const pm of nearBefore.matchAll(FILE_LINE_RE)) {
        if (!looksLikeUrl(nearBefore, pm.index ?? 0)) {
          nearPath = normalizePath(pm[1]!);
          nearLine = pm[2] ? Number.parseInt(pm[2], 10) : undefined;
        }
      }
    }
    if (nearPath) {
      lastPathMention = nearPath;
      lastLineMention = nearLine;
    } else if (headingSplit.length > 1 && POC_HEADING_RE.test(sameSectionBefore)) {
      // Do not compare standalone PoC/exploit/impact snippets against an earlier source file.
      lastPathMention = undefined;
      lastLineMention = undefined;
    }

    const rawLang = (match[1] ?? "").trim().split(/\s+/)[0] ?? "";
    const lang = rawLang.toLowerCase() || undefined;
    const rawCode = (match[2] ?? "").trim();
    const isShellBlock =
      lang === "bash" ||
      lang === "sh" ||
      lang === "shell" ||
      lang === "console" ||
      lang === "powershell" ||
      lang === "ps1" ||
      lang === "http" ||
      lang === "text" ||
      lang === "log";
    const normalizedCode = normalizeDiffBlock(rawCode, lang);

    if (!isShellBlock && looksLikeCodeLine(normalizedCode) && (nearPath || lastPathMention)) {
      snippets.push({
        language: lang,
        code: normalizedCode,
        associatedPath: nearPath ?? lastPathMention,
        associatedStartLine: nearLine ?? lastLineMention,
      });
    } else if (!isShellBlock && looksLikeCodeLine(normalizedCode) && !POC_HEADING_RE.test(sameSectionBefore)) {
      snippets.push({
        language: lang,
        code: normalizedCode,
        associatedPath: undefined,
        associatedStartLine: undefined,
      });
    }

    cursor = startIdx + match[0].length;
  }
  proseSegments.push(markdown.slice(cursor));
  const prose = proseSegments.join("\n");

  // 4. File paths & line numbers in prose
  for (const m of prose.matchAll(FILE_LINE_RE)) {
    const idx = m.index ?? 0;
    if (looksLikeUrl(prose, idx)) continue;
    const p = normalizePath(m[1]!);
    if (/^(?:www\.|github\.com|gitlab\.com|npmjs\.com|pypi\.org|localhost)/i.test(p)) continue;
    if (/^\d+\.\d+\.\d+/.test(p)) continue;
    filePaths.add(p);
    if (m[2]) {
      addLineRef(p, Number.parseInt(m[2], 10), m[3] ? Number.parseInt(m[3], 10) : undefined);
    }
  }

  for (const m of prose.matchAll(ROOT_FILE_RE)) {
    const p = normalizePath(m[1]!);
    filePaths.add(p);
    if (m[2]) {
      addLineRef(p, Number.parseInt(m[2], 10), m[3] ? Number.parseInt(m[3], 10) : undefined);
    }
  }

  // 5. Symbol claims + clause-level file bindings (e.g. "A defines betaName, B defines alphaName")
  const bindSymbol = (sym: string, paths: string[]): void => {
    if (paths.length === 0) return;
    const existing = symbolBindings[sym] ?? [];
    for (const p of paths) {
      if (!existing.includes(p)) existing.push(p);
    }
    symbolBindings[sym] = existing;
  };
  const extractClausePaths = (clause: string): string[] => {
    const found: string[] = [];
    for (const bm of clause.matchAll(BLOB_URL_RE)) {
      const p = normalizePath(bm[1]!);
      if (!found.includes(p)) found.push(p);
    }
    for (const pm of clause.matchAll(FILE_LINE_RE)) {
      if (looksLikeUrl(clause, pm.index ?? 0)) continue;
      const p = normalizePath(pm[1]!);
      if (!/^(?:www\.|github\.com|gitlab\.com|npmjs\.com|pypi\.org|localhost)/i.test(p) && !/^\d+\.\d+\.\d+/.test(p)) {
        if (!found.includes(p)) found.push(p);
      }
    }
    for (const rm of clause.matchAll(ROOT_FILE_RE)) {
      const p = normalizePath(rm[1]!);
      if (!found.includes(p)) found.push(p);
    }
    return found;
  };
  const clauses = prose.split(/\r?\n|;\s+|,\s+(?=`?[A-Za-z0-9_./-]+\.[A-Za-z0-9]+)|\. (?=[A-Z`])/);
  for (const clause of clauses) {
    const clausePaths = extractClausePaths(clause);
    const clauseSyms: string[] = [];
    const track = (raw: string): void => {
      const cleaned = raw.replace(/\(\)$/, "").replace(/::|#|\\/g, ".").trim();
      if (!isIgnoredSymbol(cleaned)) {
        symbols.add(cleaned);
        clauseSyms.push(cleaned);
      }
    };
    for (const m of clause.matchAll(BACKTICK_CALL_RE)) track(m[1]!);
    for (const m of clause.matchAll(QUALIFIED_BACKTICK_SYM_RE)) track(m[1]!);
    for (const m of clause.matchAll(PROSE_BACKTICK_SYM_RE)) track(m[1]!);
    for (const m of clause.matchAll(PROSE_CODE_SHAPE_SYM_RE)) track(m[1]!);
    if (clausePaths.length > 0) {
      for (const s of clauseSyms) bindSymbol(s, clausePaths);
    }
  }

  // 6. Dependency version claims (scoped per clause to explicitly named package.json manifests when unambiguous)
  const NPM_MANIFEST_RE = /(?:^|\/)package\.json$/i;
  const extractClauseManifests = (clause: string): Array<{ path: string; index: number }> => {
    const found: Array<{ path: string; index: number }> = [];
    const seenIdx = new Set<number>();
    const add = (rawPath: string, index: number): void => {
      const p = normalizePath(rawPath);
      if (!NPM_MANIFEST_RE.test(p) || seenIdx.has(index)) return;
      seenIdx.add(index);
      found.push({ path: p, index });
    };
    for (const bm of clause.matchAll(BLOB_URL_RE)) add(bm[1]!, bm.index ?? 0);
    for (const pm of clause.matchAll(FILE_LINE_RE)) {
      const idx = pm.index ?? 0;
      if (!looksLikeUrl(clause, idx)) add(pm[1]!, idx);
    }
    for (const rm of clause.matchAll(ROOT_FILE_RE)) add(rm[1]!, rm.index ?? 0);
    return found.sort((a, b) => a.index - b.index);
  };

  for (const clause of clauses) {
    const manifests = extractClauseManifests(clause);
    const clauseDeps: Array<{ name: string; ver: string; index: number; end: number }> = [];
    for (const m of clause.matchAll(PKG_AT_VER_RE)) {
      const index = m.index ?? 0;
      clauseDeps.push({ name: m[1]!, ver: m[2]!, index, end: index + m[0].length });
    }
    for (const m of clause.matchAll(PKG_WORD_VER_RE)) {
      const index = m.index ?? 0;
      clauseDeps.push({ name: m[1]!, ver: m[2]!, index, end: index + m[0].length });
    }
    clauseDeps.sort((a, b) => a.index - b.index);

    const uniqueAllManifests = new Set(manifests.map((m) => m.path));
    let activeManifest: string | undefined;
    let activeAmbiguous = false;
    let prevDepEnd = -1;

    for (const d of clauseDeps) {
      const between = manifests.filter((m) => m.index >= prevDepEnd && m.index < d.index);
      if (between.length > 0) {
        const uniqueBetween = new Set(between.map((m) => m.path));
        if (uniqueBetween.size === 1) {
          activeManifest = between[between.length - 1]!.path;
          activeAmbiguous = false;
        } else {
          activeManifest = undefined;
          activeAmbiguous = true;
        }
      }
      prevDepEnd = d.end;

      let declaredIn = activeAmbiguous ? undefined : activeManifest;
      if (!declaredIn && !activeAmbiguous && !manifests.some((m) => m.index < d.index) && uniqueAllManifests.size === 1) {
        declaredIn = manifests[0]!.path;
      }

      const key = `${d.name.toLowerCase()}@${d.ver}@${(declaredIn ?? "").toLowerCase()}`;
      if (!depKeys.has(key)) {
        depKeys.add(key);
        const raw = declaredIn ? `${d.name}@${d.ver} (${declaredIn})` : `${d.name}@${d.ver}`;
        dependencies.push({
          name: d.name,
          claimedVersion: d.ver,
          raw,
          ...(declaredIn ? { declaredIn } : {}),
        });
      }
    }
  }

  // 7. CVE & CWE mentions
  for (const m of markdown.matchAll(CVE_RE)) cveIds.add(m[0].toUpperCase());
  for (const m of markdown.matchAll(CWE_RE)) cweIds.add(m[0].toUpperCase());

  return {
    filePaths: [...filePaths],
    lineRefs,
    symbols: [...symbols],
    ...(Object.keys(symbolBindings).length > 0 ? { symbolBindings } : {}),
    snippets,
    dependencies,
    cveIds: [...cveIds],
    cweIds: [...cweIds],
  };
}
