import fs from "node:fs";
import path from "node:path";
import type {
  ClaimResult,
  ExtractedClaims,
  LockfileDependency,
  SymbolInfo,
  VerificationSummary,
} from "../types.js";
import { isAmbiguousBuiltinOwner } from "../extractor/markdown-extractor.js";
import {
  checkGitHistoricalPath,
  closestMatches,
  extractSemanticTokens,
  isLikelyTestOrFixturePath,
  tokenContainmentSimilarity,
  tokenizeCode,
} from "./utils.js";

export interface RepoIndex {
  repoPath: string;
  files: Set<string>;
  fileContents: Map<string, string>;
  symbols: SymbolInfo[];
  symbolsByName: Map<string, SymbolInfo[]>;
  dependencies: Map<string, LockfileDependency[]>;
  outOfScopePatterns: string[];
}

export function parseSecurityMdOutOfScope(securityMdContent: string): string[] {
  const patterns: string[] = [];
  let inOutOfScope = false;

  for (const line of securityMdContent.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^#{1,4}\s+/.test(trimmed)) {
      inOutOfScope = /out[\s-]*of[\s-]*scope|excluded|non-qualifying|ignored/i.test(trimmed);
      continue;
    }
    if (inOutOfScope || /out[\s-]*of[\s-]*scope/i.test(trimmed)) {
      for (const m of trimmed.matchAll(/`([^`]+)`/g)) {
        const token = m[1]!.trim().replace(/^\.\//, "");
        if (token.length >= 2 && token.length <= 80 && !/\s/.test(token)) {
          patterns.push(token.toLowerCase());
        }
      }
    }
  }
  return [...new Set(patterns)];
}

function matchesScopePattern(relPath: string, pattern: string): boolean {
  const p = relPath.toLowerCase();
  const clean = pattern.replace(/\*+$/g, "").replace(/\/+$/g, "");
  if (!clean) return false;
  return p === clean || p.startsWith(`${clean}/`) || p.includes(`/${clean}/`) || p.endsWith(clean);
}

/**
 * Dimension 1: Verify every claimed file path (and line bounds) against HEAD & git history.
 */
export function verifyPaths(claims: ExtractedClaims, index: RepoIndex): ClaimResult[] {
  const results: ClaimResult[] = [];
  const allFiles = [...index.files];

  for (const claimedPath of claims.filePaths) {
    if (index.files.has(claimedPath)) {
      results.push({
        dimension: "file_path",
        status: "verified",
        claim: claimedPath,
        message: `File exists at HEAD: \`${claimedPath}\`.`,
      });
    } else {
      // Check suffix match (e.g., report omitted leading `packages/core/` or `src/`).
      const suffixHits = allFiles.filter((f) => f.endsWith(`/${claimedPath}`) || f === claimedPath);
      if (suffixHits.length > 0) {
        results.push({
          dimension: "file_path",
          status: "verified",
          claim: claimedPath,
          message: `Path matched via repository suffix: \`${suffixHits[0]}\`.`,
          evidence: { matchedPaths: suffixHits.slice(0, 3) },
        });
        continue;
      }

      const historical = checkGitHistoricalPath(index.repoPath, claimedPath);
      const nearest = closestMatches(claimedPath, allFiles, 3);
      results.push({
        dimension: "file_path",
        status: "contradicted",
        claim: claimedPath,
        message: historical
          ? `File \`${claimedPath}\` does not exist at HEAD (last seen in git history: ${historical}).`
          : `File \`${claimedPath}\` does not exist in the repository.${
              nearest.length ? ` Closest files: ${nearest.map((n) => `\`${n}\``).join(", ")}.` : ""
            }`,
        evidence: { historicalCommit: historical, closestFiles: nearest },
      });
    }
  }

  // Verify explicit line references are within actual file line count.
  for (const ref of claims.lineRefs) {
    const resolved = resolvePathInIndex(ref.path, index);
    if (!resolved) continue;
    const content = index.fileContents.get(resolved);
    if (content === undefined) continue;
    const lineCount = content.split(/\r?\n/).length;
    const maxLine = ref.endLine ?? ref.startLine;
    if (ref.startLine < 1 || maxLine > lineCount) {
      results.push({
        dimension: "file_path",
        status: "contradicted",
        claim: `${ref.path}:${ref.startLine}${ref.endLine ? `-${ref.endLine}` : ""}`,
        message: `Claimed line ${maxLine} exceeds actual line count (${lineCount}) of \`${resolved}\`.`,
        evidence: { claimedLine: maxLine, actualLineCount: lineCount },
      });
    }
  }

  return results;
}

/**
 * Dimension 2: Verify every claimed AST symbol against multi-language index.
 */
export function verifySymbols(claims: ExtractedClaims, index: RepoIndex): ClaimResult[] {
  const results: ClaimResult[] = [];
  const allSymbolNames = [...index.symbolsByName.keys()];

  for (const sym of claims.symbols) {
    const parts = sym.split(".");
    const directHits = index.symbolsByName.get(sym) ?? [];
    const tailTwo = parts.length >= 3 ? parts.slice(-2).join(".") : null;
    const tailTwoHits = tailTwo ? (index.symbolsByName.get(tailTwo) ?? []) : [];
    const bareName = parts[parts.length - 1]!;
    const GENERIC_LEAVES = new Set(["get", "set", "new", "run", "call", "init", "read", "write", "open", "close", "parse", "match", "check", "start", "stop", "send"]);
    const allowBareFallback = parts.length === 1 || parts.length === 2 || !GENERIC_LEAVES.has(bareName.toLowerCase());
    const bareHits = bareName !== sym && allowBareFallback ? (index.symbolsByName.get(bareName) ?? []) : [];
    const hits = directHits.length > 0 ? directHits : tailTwoHits.length > 0 ? tailTwoHits : bareHits;

    if (hits.length === 0 && isAmbiguousBuiltinOwner(sym)) {
      const owner = parts[0]!;
      if (!index.symbolsByName.has(owner)) {
        // Stdlib/Web API call (e.g. `headers.get`, `File.expand_path`) on an owner type not defined in this repo.
        continue;
      }
    }

    if (hits.length > 0) {
      // Cross-check file <-> symbol relationship when the report references concrete repository source file(s).
      const claimedCodeFiles: string[] = [];
      for (const cp of claims.filePaths) {
        const resolved = resolvePathInIndex(cp, index);
        if (resolved && index.fileContents.has(resolved)) claimedCodeFiles.push(resolved);
      }
      const inClaimedFile = claimedCodeFiles.length > 0
        ? hits.filter((h) => claimedCodeFiles.includes(h.filePath))
        : hits;
      const referencedInClaimedFile =
        claimedCodeFiles.length > 0 && inClaimedFile.length === 0
          ? claimedCodeFiles.some((f) => {
              const content = index.fileContents.get(f) ?? "";
              return new RegExp(`\\b${bareName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(content);
            })
          : true;

      if (claimedCodeFiles.length > 0 && inClaimedFile.length === 0 && !referencedInClaimedFile) {
        const first = hits[0]!;
        results.push({
          dimension: "ast_symbol",
          status: "contradicted",
          claim: sym,
          message: `Symbol \`${sym}\` exists at \`${first.filePath}:${first.startLine}\`, not in claimed file(s): ${claimedCodeFiles.map((f) => `\`${f}\``).join(", ")}.`,
          evidence: {
            actualLocations: hits.slice(0, 5).map((h) => `${h.filePath}:${h.startLine}`),
            claimedFiles: claimedCodeFiles,
            mismatch: "file_symbol_mismatch",
          },
        });
      } else {
        const first = inClaimedFile[0] ?? hits[0]!;
        results.push({
          dimension: "ast_symbol",
          status: "verified",
          claim: sym,
          message: `Symbol \`${sym}\` exists (${first.kind} at \`${first.filePath}:${first.startLine}\`${
            hits.length > 1 ? ` + ${hits.length - 1} more` : ""
          }).`,
          evidence: {
            locations: (inClaimedFile.length > 0 ? inClaimedFile : hits).slice(0, 5).map((h) => `${h.filePath}:${h.startLine}`),
          },
        });
      }
    } else {
      const nearest = closestMatches(sym, allSymbolNames, 3);
      results.push({
        dimension: "ast_symbol",
        status: "contradicted",
        claim: sym,
        message: `Symbol \`${sym}\` was not found in the repository AST index.${
          nearest.length ? ` Closest symbols: ${nearest.map((n) => `\`${n}\``).join(", ")}.` : ""
        }`,
        evidence: { closestSymbols: nearest },
      });
    }
  }

  return results;
}

/**
 * Dimension 3: Verify quoted code snippets against claimed target files via sliding-window token similarity.
 */
export function verifySnippets(claims: ExtractedClaims, index: RepoIndex): ClaimResult[] {
  const results: ClaimResult[] = [];

  for (let i = 0; i < claims.snippets.length; i++) {
    const snip = claims.snippets[i]!;
    const snippetTokens = tokenizeCode(snip.code);
    const snippetSemantic = extractSemanticTokens(snip.code);
    if (snippetTokens.length < 6) continue;

    const label = snip.associatedPath
      ? `snippet#${i + 1} (${snip.associatedPath}${snip.associatedStartLine ? `:${snip.associatedStartLine}` : ""})`
      : `snippet#${i + 1}`;

    const candidateFiles: string[] = [];
    if (snip.associatedPath) {
      const resolved = resolvePathInIndex(snip.associatedPath, index);
      if (resolved) candidateFiles.push(resolved);
    }
    if (candidateFiles.length === 0) {
      // Search claimed files that exist first; avoid scanning 10,000 unrelated files unnecessarily.
      for (const p of claims.filePaths) {
        const r = resolvePathInIndex(p, index);
        if (r && !candidateFiles.includes(r)) candidateFiles.push(r);
      }
    }
    if (candidateFiles.length === 0) {
      results.push({
        dimension: "code_snippet",
        status: "unverified",
        claim: label,
        message: "Quoted code snippet has no associated existing file path to verify against.",
      });
      continue;
    }

    let bestScore = 0;
    let bestFile = candidateFiles[0]!;
    let bestWindowStart = 1;
    let bestWindowChunk = "";
    const snippetLineCount = Math.max(1, snip.code.split(/\r?\n/).length);

    for (const file of candidateFiles) {
      const content = index.fileContents.get(file);
      if (!content) continue;
      const lines = content.split(/\r?\n/);

      // Fast check around associatedStartLine first, then sliding window over file.
      const windowSize = Math.min(lines.length, Math.max(snippetLineCount + 6, 12));
      const step = Math.max(1, Math.floor(windowSize / 3));
      for (let start = 0; start < lines.length; start += step) {
        const chunk = lines.slice(start, start + windowSize).join("\n");
        const rawScore = tokenContainmentSimilarity(snippetTokens, tokenizeCode(chunk));
        const semScore =
          snippetSemantic.length >= 3
            ? tokenContainmentSimilarity(snippetSemantic, extractSemanticTokens(chunk))
            : rawScore;
        // Weight semantic identifiers heavily so matching punctuation/signatures cannot hide fabricated bodies.
        const score = Number(Math.min(rawScore, 0.35 * rawScore + 0.65 * semScore).toFixed(3));
        if (score > bestScore) {
          bestScore = score;
          bestFile = file;
          bestWindowStart = start + 1;
          bestWindowChunk = chunk;
        }
        if (bestScore >= 0.95) break;
      }
    }

    // Check for fabricated call expressions: a quoted snippet that borrows a real function signature
    // while inventing function calls (e.g., strcpy/system/execSync) absent from the matched code window.
    const CALL_EXCLUDE = new Set(["if", "for", "while", "switch", "catch", "return", "sizeof", "typeof", "function", "def", "new"]);
    const snippetCalls = new Set<string>();
    for (const cm of snip.code.matchAll(/\b([A-Za-z_][A-Za-z0-9_]{2,})\s*\(/g)) {
      const cname = cm[1]!;
      if (!CALL_EXCLUDE.has(cname.toLowerCase())) {
        snippetCalls.add(cname);
      }
    }
    const windowIdSet = new Set(extractSemanticTokens(bestWindowChunk));
    const missingCalls = [...snippetCalls].filter((fn) => !windowIdSet.has(fn));
    const hasFabricatedBodyCalls = snippetLineCount >= 2 && missingCalls.length >= 2 && missingCalls.length >= snippetCalls.size * 0.5;

    if (hasFabricatedBodyCalls) {
      results.push({
        dimension: "code_snippet",
        status: "contradicted",
        claim: label,
        message: `Quoted snippet references call(s) absent from \`${bestFile}\` near line ${bestWindowStart}: ${missingCalls.map((c) => `\`${c}()\``).join(", ")}.`,
        evidence: {
          bestFile,
          nearLine: bestWindowStart,
          similarity: bestScore,
          missingCalls,
        },
      });
    } else if (bestScore >= 0.65) {
      results.push({
        dimension: "code_snippet",
        status: "verified",
        claim: label,
        message: `Quoted code matches \`${bestFile}\` near line ${bestWindowStart} (${Math.round(bestScore * 100)}% token overlap).`,
        evidence: { matchedFile: bestFile, nearLine: bestWindowStart, similarity: bestScore },
      });
    } else if (bestScore >= 0.40) {
      results.push({
        dimension: "code_snippet",
        status: "warning",
        claim: label,
        message: `Quoted code only partially matches \`${bestFile}\` (${Math.round(bestScore * 100)}% token overlap — may be abridged or from an older commit).`,
        evidence: { bestFile, nearLine: bestWindowStart, similarity: bestScore },
      });
    } else {
      results.push({
        dimension: "code_snippet",
        status: "contradicted",
        claim: label,
        message: `Quoted code does not match \`${bestFile}\` at HEAD (max token overlap: ${Math.round(bestScore * 100)}%).`,
        evidence: { bestFile, similarity: bestScore },
      });
    }
  }

  return results;
}

function parseSemver(v: string): [number, number, number] | null {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(v.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
}

function cmpSemver(a: [number, number, number], b: [number, number, number]): number {
  for (let i = 0; i < 3; i++) {
    if (a[i]! !== b[i]!) return a[i]! - b[i]!;
  }
  return 0;
}

function isRangeSpec(spec: string): boolean {
  return /^(?:[\^~><=*]|.*\s+[<>=])/.test(spec.trim());
}

function satisfiesVersionRange(claimed: string, spec: string): boolean {
  const c = parseSemver(claimed);
  if (!c) return false;
  const trimmed = spec.trim();
  if (trimmed === "*" || trimmed === "latest") return true;
  if (trimmed.startsWith("^")) {
    const b = parseSemver(trimmed.slice(1));
    if (!b) return false;
    if (cmpSemver(c, b) < 0) return false;
    const upper: [number, number, number] = b[0] > 0 ? [b[0] + 1, 0, 0] : b[1] > 0 ? [0, b[1] + 1, 0] : [0, 0, b[2] + 1];
    return cmpSemver(c, upper) < 0;
  }
  if (trimmed.startsWith("~")) {
    const b = parseSemver(trimmed.slice(1));
    if (!b) return false;
    return cmpSemver(c, b) >= 0 && cmpSemver(c, [b[0], b[1] + 1, 0]) < 0;
  }
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length > 0 && parts.every((p) => /^(?:>=|<=|>|<|=)\s*v?\d/.test(p))) {
    return parts.every((p) => {
      const m = /^(>=|<=|>|<|=)\s*(.+)$/.exec(p);
      if (!m) return false;
      const b = parseSemver(m[2]!);
      if (!b) return false;
      const d = cmpSemver(c, b);
      if (m[1] === ">=") return d >= 0;
      if (m[1] === "<=") return d <= 0;
      if (m[1] === ">") return d > 0;
      if (m[1] === "<") return d < 0;
      return d === 0;
    });
  }
  return false;
}

export function summarizeVerificationResults(results: ClaimResult[]): VerificationSummary {
  let verified = 0;
  let contradicted = 0;
  let warnings = 0;
  let unverified = 0;

  for (const r of results) {
    if (r.status === "verified") verified++;
    else if (r.status === "contradicted") contradicted++;
    else if (r.status === "warning") warnings++;
    else unverified++;
  }

  const factChecked = verified + contradicted;
  const contradictionRatio = factChecked > 0 ? Number((contradicted / factChecked).toFixed(3)) : 0;

  let triageHint: VerificationSummary["triageHint"] = "looks_grounded";
  if (results.length === 0) {
    triageHint = "no_checkable_claims";
  } else if (contradicted >= 2 || (factChecked >= 2 && contradictionRatio >= 0.5)) {
    triageHint = "high_contradiction_rate";
  } else if (contradicted >= 1 || warnings >= 1) {
    triageHint = "needs_clarification";
  } else if (verified === 0 && unverified > 0) {
    triageHint = "insufficient_evidence";
  }

  return {
    totalClaims: results.length,
    verified,
    contradicted,
    warnings,
    unverified,
    contradictionRatio,
    triageHint,
  };
}

/**
 * Dimension 4: Verify claimed package@version against parsed repository lockfiles & manifests.
 */
export function verifyDependencies(claims: ExtractedClaims, index: RepoIndex): ClaimResult[] {
  const results: ClaimResult[] = [];

  for (const dep of claims.dependencies) {
    const actualList = index.dependencies.get(dep.name.toLowerCase()) ?? [];
    if (actualList.length === 0) {
      results.push({
        dimension: "dependency_version",
        status: "contradicted",
        claim: dep.raw,
        message: `Dependency \`${dep.name}\` (claimed ${dep.claimedVersion}) was not found in any parsed manifest or lockfile.`,
      });
      continue;
    }

    const exact = actualList.find(
      (a) => a.version === dep.claimedVersion || a.version.startsWith(`${dep.claimedVersion}.`),
    );
    if (exact) {
      results.push({
        dimension: "dependency_version",
        status: "verified",
        claim: dep.raw,
        message: `Dependency \`${dep.name}@${dep.claimedVersion}\` matches \`${exact.sourceFile}\` (${exact.version}).`,
        evidence: { sourceFile: exact.sourceFile, actualVersion: exact.version },
      });
    } else {
      const hasExactLockPin = actualList.some((a) => /lock/i.test(a.sourceFile) && !isRangeSpec(a.version));
      const rangeMatch = !hasExactLockPin
        ? actualList.find((a) => isRangeSpec(a.version) && satisfiesVersionRange(dep.claimedVersion, a.version))
        : undefined;
      if (rangeMatch) {
        results.push({
          dimension: "dependency_version",
          status: "unverified",
          claim: dep.raw,
          message: `Version \`${dep.claimedVersion}\` is compatible with declared range \`${rangeMatch.version}\` (\`${rangeMatch.sourceFile}\`), but no lockfile pin confirms the installed version.`,
          evidence: { declaredRange: rangeMatch.version, sourceFile: rangeMatch.sourceFile },
        });
        continue;
      }
      const sorted = [...actualList].sort((a, b) => {
        const aRoot = a.sourceFile.includes("/") ? 1 : 0;
        const bRoot = b.sourceFile.includes("/") ? 1 : 0;
        if (aRoot !== bRoot) return aRoot - bRoot;
        const aLock = /lock/i.test(a.sourceFile) ? 1 : 0;
        const bLock = /lock/i.test(b.sourceFile) ? 1 : 0;
        return aLock - bLock;
      });
      const actualSummary = [...new Set(sorted.map((a) => `${a.version} (${a.sourceFile})`))].join(", ");
      results.push({
        dimension: "dependency_version",
        status: "contradicted",
        claim: dep.raw,
        message: `Version mismatch for \`${dep.name}\`: report claims \`${dep.claimedVersion}\`, repository has ${actualSummary}.`,
        evidence: { claimedVersion: dep.claimedVersion, actual: sorted.slice(0, 5) },
      });
    }
  }

  return results;
}

/**
 * Dimension 5: Flag claims targeting test/fixture/example directories or SECURITY.md out-of-scope paths.
 */
export function verifySecurityScope(claims: ExtractedClaims, index: RepoIndex): ClaimResult[] {
  const results: ClaimResult[] = [];

  for (const p of claims.filePaths) {
    const resolved = resolvePathInIndex(p, index) ?? p;
    const hitPattern = index.outOfScopePatterns.find((pat) => matchesScopePattern(resolved, pat));
    if (hitPattern) {
      results.push({
        dimension: "security_scope",
        status: "warning",
        claim: resolved,
        message: `Path \`${resolved}\` matches an out-of-scope pattern (\`${hitPattern}\`) declared in SECURITY.md.`,
        evidence: { pattern: hitPattern },
      });
    } else if (isLikelyTestOrFixturePath(resolved)) {
      results.push({
        dimension: "security_scope",
        status: "warning",
        claim: resolved,
        message: `Path \`${resolved}\` appears to be a test, fixture, example, or documentation file rather than production code.`,
      });
    }
  }

  return results;
}

/**
 * Dimension 6: Lightweight non-test call-site reachability hint for verified symbols.
 */
export function verifyReachability(claims: ExtractedClaims, index: RepoIndex): ClaimResult[] {
  const results: ClaimResult[] = [];

  for (const sym of claims.symbols) {
    const bare = sym.includes(".") ? sym.split(".").pop()! : sym;
    const directHits = index.symbolsByName.get(sym) ?? [];
    const hits = directHits.length > 0 ? directHits : bare !== sym ? (index.symbolsByName.get(bare) ?? []) : [];
    if (hits.length === 0) continue;
    const allInTests = hits.every((h) => isLikelyTestOrFixturePath(h.filePath));
    if (allInTests) {
      results.push({
        dimension: "reachability",
        status: "warning",
        claim: sym,
        message: `Symbol \`${sym}\` is only defined in test/fixture/example files (${hits[0]!.filePath}).`,
      });
      continue;
    }

    const callRe = new RegExp(`\\b${bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g");
    let nonTestRefs = 0;
    for (const [file, content] of index.fileContents.entries()) {
      if (isLikelyTestOrFixturePath(file)) continue;
      const matches = content.match(callRe);
      if (matches) nonTestRefs += matches.length;
    }
    // Subtract definitions themselves.
    const externalRefs = Math.max(0, nonTestRefs - hits.length);
    if (externalRefs === 0) {
      results.push({
        dimension: "reachability",
        status: "warning",
        claim: sym,
        message: `Symbol \`${sym}\` has 0 references outside its definition in non-test source files (may be unused/dead code or dynamically invoked).`,
        evidence: { externalRefs },
      });
    }
  }

  return results;
}

export function resolvePathInIndex(claimed: string, index: RepoIndex): string | undefined {
  if (index.files.has(claimed)) return claimed;
  for (const f of index.files) {
    if (f.endsWith(`/${claimed}`)) return f;
  }
  return undefined;
}

export function loadSecurityMd(repoPath: string, customSecurityMd?: string): string[] {
  const candidates = customSecurityMd
    ? [path.resolve(repoPath, customSecurityMd)]
    : [
        path.join(repoPath, "SECURITY.md"),
        path.join(repoPath, ".github", "SECURITY.md"),
        path.join(repoPath, "docs", "SECURITY.md"),
      ];
  for (const file of candidates) {
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      return parseSecurityMdOutOfScope(fs.readFileSync(file, "utf-8"));
    }
  }
  return [];
}
