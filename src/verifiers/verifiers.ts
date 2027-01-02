import fs from "node:fs";
import path from "node:path";
import semver from "semver";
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
  /** Optional set of language-adapter source files used for reachability reference counting. */
  sourceFiles?: Set<string>;
  /** Optional map of adapter-matched paths skipped during indexing (e.g. `size_limit`). */
  skippedFiles?: Map<string, string>;
  /** Per-report supplemental file contents (e.g. referenced Markdown) kept out of `fileContents`. */
  extraFileContents?: Map<string, string>;
  symbols: SymbolInfo[];
  symbolsByName: Map<string, SymbolInfo[]>;
  dependencies: Map<string, LockfileDependency[]>;
  outOfScopePatterns: string[];
}

function getReadableFileContent(index: RepoIndex, relPath: string): string | undefined {
  return index.fileContents.get(relPath) ?? index.extraFileContents?.get(relPath);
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
    const content = getReadableFileContent(index, resolved);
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

    // Resolve explicitly bound / claimed files first so symbols bound to a skipped file (e.g. size_limit)
    // are reported as `unverified` rather than contradicted or verified by a same-named symbol elsewhere.
    const boundRaw = claims.symbolBindings?.[sym];
    const scopeCandidates = boundRaw && boundRaw.length > 0 ? boundRaw : claims.filePaths;
    const claimedCodeFiles: string[] = [];
    const claimedSkippedFiles: Array<{ path: string; reason: string }> = [];
    for (const cp of scopeCandidates) {
      const resolved = resolvePathInIndex(cp, index);
      if (!resolved) continue;
      const skipReason = index.skippedFiles?.get(resolved);
      if (skipReason) {
        if (!claimedSkippedFiles.some((item) => item.path === resolved)) {
          claimedSkippedFiles.push({ path: resolved, reason: skipReason });
        }
      } else if (index.fileContents.has(resolved)) {
        claimedCodeFiles.push(resolved);
      }
    }

    if (claimedCodeFiles.length === 0 && claimedSkippedFiles.length > 0) {
      const primary = claimedSkippedFiles[0]!;
      results.push({
        dimension: "ast_symbol",
        status: "unverified",
        claim: sym,
        message: `Symbol \`${sym}\` could not be checked because \`${primary.path}\` was skipped during indexing (${primary.reason}).`,
        evidence: {
          reason: primary.reason,
          path: primary.path,
          skippedFiles: claimedSkippedFiles,
        },
      });
      continue;
    }

    if (hits.length > 0) {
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
        if (claimedSkippedFiles.length > 0) {
          const primary = claimedSkippedFiles[0]!;
          results.push({
            dimension: "ast_symbol",
            status: "unverified",
            claim: sym,
            message: `Symbol \`${sym}\` was not found in indexed file(s), and bound file \`${primary.path}\` was skipped during indexing (${primary.reason}).`,
            evidence: {
              reason: primary.reason,
              path: primary.path,
              skippedFiles: claimedSkippedFiles,
            },
          });
        } else {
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
        }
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
    } else if (claimedSkippedFiles.length > 0) {
      const primary = claimedSkippedFiles[0]!;
      results.push({
        dimension: "ast_symbol",
        status: "unverified",
        claim: sym,
        message: `Symbol \`${sym}\` could not be checked because \`${primary.path}\` was skipped during indexing (${primary.reason}).`,
        evidence: {
          reason: primary.reason,
          path: primary.path,
          skippedFiles: claimedSkippedFiles,
        },
      });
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
      const content = getReadableFileContent(index, file);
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

function isRangeSpec(spec: string): boolean {
  const trimmed = spec.trim();
  if (!trimmed) return false;
  if (semver.valid(trimmed)) return false;
  return semver.validRange(trimmed) !== null;
}

function satisfiesVersionRange(claimed: string, spec: string): boolean {
  const normalizedClaim = semver.valid(claimed) ?? semver.coerce(claimed)?.version;
  if (!normalizedClaim) return false;
  const range = semver.validRange(spec.trim());
  if (!range) return false;
  return semver.satisfies(normalizedClaim, range, { includePrerelease: true });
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

function resolveManifestInIndex(
  claimed: string,
  index: RepoIndex,
): { path?: string; ambiguous?: boolean } {
  if (index.files.has(claimed)) return { path: claimed };
  const matches = [...index.files].filter((f) => f.endsWith(`/${claimed}`));
  if (matches.length === 1) return { path: matches[0] };
  if (matches.length > 1) return { ambiguous: true };
  return {};
}

function isReadableJsonObject(content: string): boolean {
  try {
    const parsed = JSON.parse(content) as unknown;
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

/**
 * Dimension 4: Verify claimed package@version against parsed repository lockfiles & manifests.
 */
export function verifyDependencies(claims: ExtractedClaims, index: RepoIndex): ClaimResult[] {
  const results: ClaimResult[] = [];

  for (const dep of claims.dependencies) {
    const actualList = index.dependencies.get(dep.name.toLowerCase()) ?? [];

    if (dep.declaredIn) {
      const target = resolveManifestInIndex(dep.declaredIn, index);
      if (target.ambiguous) {
        results.push({
          dimension: "dependency_version",
          status: "unverified",
          claim: dep.raw,
          message: `Named manifest \`${dep.declaredIn}\` matches multiple files in the repository, so \`${dep.name}@${dep.claimedVersion}\` could not be uniquely scoped.`,
          evidence: { declaredIn: dep.declaredIn, reason: "manifest_ambiguous" },
        });
        continue;
      }
      const manifestPath = target.path;
      const manifestContent = manifestPath ? index.fileContents.get(manifestPath) : undefined;
      if (
        !manifestPath ||
        manifestContent === undefined ||
        (/(?:^|\/)package\.json$/i.test(manifestPath) && !isReadableJsonObject(manifestContent))
      ) {
        results.push({
          dimension: "dependency_version",
          status: "unverified",
          claim: dep.raw,
          message: `Named manifest \`${dep.declaredIn}\` could not be read, so \`${dep.name}@${dep.claimedVersion}\` cannot be verified from it (other workspace manifests were not substituted).`,
          evidence: { declaredIn: dep.declaredIn, reason: "manifest_unreadable" },
        });
        continue;
      }

      const scopedActual = actualList.filter((a) => a.sourceFile === manifestPath);
      const otherManifests = actualList.filter((a) => a.sourceFile !== manifestPath);
      const contextEvidence =
        otherManifests.length > 0 ? { otherManifests: otherManifests.slice(0, 5) } : {};

      if (scopedActual.length === 0) {
        results.push({
          dimension: "dependency_version",
          status: "contradicted",
          claim: dep.raw,
          message: `Dependency \`${dep.name}\` (claimed ${dep.claimedVersion}) is not declared in \`${manifestPath}\`.`,
          evidence: {
            sourceFile: manifestPath,
            declaredIn: manifestPath,
            ...contextEvidence,
          },
        });
        continue;
      }

      const exact = scopedActual.find(
        (a) => a.version === dep.claimedVersion || a.version.startsWith(`${dep.claimedVersion}.`),
      );
      if (exact) {
        results.push({
          dimension: "dependency_version",
          status: "verified",
          claim: dep.raw,
          message: `Dependency \`${dep.name}@${dep.claimedVersion}\` matches \`${manifestPath}\` (${exact.version}).`,
          evidence: {
            sourceFile: manifestPath,
            declaredIn: manifestPath,
            actualVersion: exact.version,
          },
        });
        continue;
      }

      const rangeMatch = scopedActual.find(
        (a) => isRangeSpec(a.version) && satisfiesVersionRange(dep.claimedVersion, a.version),
      );
      if (rangeMatch) {
        results.push({
          dimension: "dependency_version",
          status: "unverified",
          claim: dep.raw,
          message: `Version \`${dep.claimedVersion}\` is compatible with declared range \`${rangeMatch.version}\` in \`${manifestPath}\`, but no lockfile pin confirms the installed version.`,
          evidence: {
            declaredRange: rangeMatch.version,
            sourceFile: manifestPath,
            declaredIn: manifestPath,
            ...contextEvidence,
          },
        });
        continue;
      }

      const actualSummary = [...new Set(scopedActual.map((a) => `${a.version} (${a.sourceFile})`))].join(", ");
      results.push({
        dimension: "dependency_version",
        status: "contradicted",
        claim: dep.raw,
        message: `Version mismatch for \`${dep.name}\` in \`${manifestPath}\`: report claims \`${dep.claimedVersion}\`, \`${manifestPath}\` has ${actualSummary}.`,
        evidence: {
          sourceFile: manifestPath,
          declaredIn: manifestPath,
          claimedVersion: dep.claimedVersion,
          actualVersion: scopedActual[0]!.version,
          actual: scopedActual.slice(0, 5),
          ...contextEvidence,
        },
      });
      continue;
    }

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
      if (index.sourceFiles && !index.sourceFiles.has(file)) continue;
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
