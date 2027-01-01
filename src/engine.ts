import fs from "node:fs";
import path from "node:path";
import { extractClaimsFromMarkdown } from "./extractor/markdown-extractor.js";
import { createDefaultLanguageRegistry, LanguageRegistry } from "./languages/registry.js";
import { createDefaultLockfileRegistry, LockfileRegistry } from "./lockfiles/registry.js";
import type {
  ClaimResult,
  LockfileDependency,
  SymbolInfo,
  VerificationReport,
  VerificationSummary,
} from "./types.js";
import {
  loadSecurityMd,
  type RepoIndex,
  verifyDependencies,
  verifyPaths,
  verifyReachability,
  verifySecurityScope,
  verifySnippets,
  verifySymbols,
} from "./verifiers/verifiers.js";

export const TOOL_VERSION = "0.5.0";

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  "dist",
  "build",
  "target",
  ".next",
  ".nuxt",
  "coverage",
  "vendor",
]);

const MAX_FILE_BYTES = 1_500_000;

export interface VerifyOptions {
  repoPath: string;
  reportMarkdown: string;
  reportSource?: string;
  securityMdPath?: string;
  languageRegistry?: LanguageRegistry;
  lockfileRegistry?: LockfileRegistry;
}

function walkRepo(root: string): string[] {
  const results: string[] = [];

  const recurse = (dir: string, relPrefix: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        recurse(path.join(dir, entry.name), relPrefix ? `${relPrefix}/${entry.name}` : entry.name);
      } else if (entry.isFile()) {
        results.push(relPrefix ? `${relPrefix}/${entry.name}` : entry.name);
      }
    }
  };

  recurse(root, "");
  return results;
}

export function buildRepoIndex(
  repoPath: string,
  languageRegistry: LanguageRegistry,
  lockfileRegistry: LockfileRegistry,
  securityMdPath?: string,
): RepoIndex {
  const absRepo = path.resolve(repoPath);
  const relFiles = walkRepo(absRepo);
  const files = new Set<string>(relFiles);
  const fileContents = new Map<string, string>();
  const symbols: SymbolInfo[] = [];
  const symbolsByName = new Map<string, SymbolInfo[]>();
  const dependencies = new Map<string, LockfileDependency[]>();

  const addSymbol = (key: string, sym: SymbolInfo): void => {
    const arr = symbolsByName.get(key);
    if (arr) arr.push(sym);
    else symbolsByName.set(key, [sym]);
  };

  for (const rel of relFiles) {
    const abs = path.join(absRepo, rel);
    const langAdapter = languageRegistry.resolve(rel);
    const lockAdapter = lockfileRegistry.resolve(rel);
    if (!langAdapter && !lockAdapter) continue;

    let stat: fs.Stats;
    try {
      stat = fs.statSync(abs);
    } catch {
      continue;
    }
    if (stat.size > MAX_FILE_BYTES) continue;

    let content: string;
    try {
      content = fs.readFileSync(abs, "utf-8");
    } catch {
      continue;
    }

    fileContents.set(rel, content);

    if (langAdapter) {
      const extracted = langAdapter.extractSymbols(content, rel);
      for (const sym of extracted) {
        symbols.push(sym);
        addSymbol(sym.name, sym);
        if (sym.qualifiedName !== sym.name) {
          addSymbol(sym.qualifiedName, sym);
        }
      }
    }

    if (lockAdapter) {
      for (const dep of lockAdapter.parse(content, rel)) {
        const key = dep.name.toLowerCase();
        const list = dependencies.get(key);
        if (list) list.push(dep);
        else dependencies.set(key, [dep]);
      }
    }
  }

  return {
    repoPath: absRepo,
    files,
    fileContents,
    symbols,
    symbolsByName,
    dependencies,
    outOfScopePatterns: loadSecurityMd(absRepo, securityMdPath),
  };
}

function summarizeResults(results: ClaimResult[]): VerificationSummary {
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

export function verifyWithIndex(
  index: RepoIndex,
  reportMarkdown: string,
  reportSource = "<markdown>",
): VerificationReport {
  const extracted = extractClaimsFromMarkdown(reportMarkdown);

  // Ensure any mentioned text files not covered by language/lockfile adapters can still be verified for lines/snippets.
  for (const p of extracted.filePaths) {
    if (index.files.has(p) && !index.fileContents.has(p)) {
      const abs = path.join(index.repoPath, p);
      try {
        const stat = fs.statSync(abs);
        if (stat.size <= MAX_FILE_BYTES) {
          index.fileContents.set(p, fs.readFileSync(abs, "utf-8"));
        }
      } catch {
        // Ignore unreadable file.
      }
    }
  }

  const results: ClaimResult[] = [
    ...verifyPaths(extracted, index),
    ...verifySymbols(extracted, index),
    ...verifySnippets(extracted, index),
    ...verifyDependencies(extracted, index),
    ...verifySecurityScope(extracted, index),
    ...verifyReachability(extracted, index),
  ];

  return {
    toolVersion: TOOL_VERSION,
    repoPath: index.repoPath,
    reportSource,
    indexedFiles: index.files.size,
    indexedSymbols: index.symbols.length,
    indexedDependencies: index.dependencies.size,
    extracted,
    results,
    summary: summarizeResults(results),
  };
}

export function verifyReport(options: VerifyOptions): VerificationReport {
  const langReg = options.languageRegistry ?? createDefaultLanguageRegistry();
  const lockReg = options.lockfileRegistry ?? createDefaultLockfileRegistry();

  const index = buildRepoIndex(options.repoPath, langReg, lockReg, options.securityMdPath);
  return verifyWithIndex(index, options.reportMarkdown, options.reportSource ?? "<markdown>");
}
