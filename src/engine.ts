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
} from "./types.js";
import {
  loadSecurityMd,
  type RepoIndex,
  summarizeVerificationResults,
  verifyDependencies,
  verifyPaths,
  verifyReachability,
  verifySecurityScope,
  verifySnippets,
  verifySymbols,
} from "./verifiers/verifiers.js";

export const TOOL_VERSION = "0.8.4";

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

/** The target repository itself could not be read, so no claim can be checked against it. */
export class RepoReadError extends Error {
  constructor(repoPath: string, cause: unknown) {
    const code = (cause as NodeJS.ErrnoException | undefined)?.code;
    super(`Repository directory cannot be read: ${repoPath}${code ? ` (${code})` : ""}`, { cause });
    this.name = "RepoReadError";
  }
}

function walkRepo(root: string): string[] {
  const results: string[] = [];

  const recurse = (dir: string, relPrefix: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      // Without the root there is nothing to check. An unreadable subfolder is only skipped.
      if (dir === root) throw new RepoReadError(root, err);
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
  const sourceFiles = new Set<string>();
  const skippedFiles = new Map<string, string>();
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
    if (stat.size > MAX_FILE_BYTES) {
      skippedFiles.set(rel, "size_limit");
      continue;
    }

    let content: string;
    try {
      content = fs.readFileSync(abs, "utf-8");
    } catch {
      continue;
    }

    fileContents.set(rel, content);

    if (langAdapter) {
      sourceFiles.add(rel);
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
    sourceFiles,
    skippedFiles,
    symbols,
    symbolsByName,
    dependencies,
    outOfScopePatterns: loadSecurityMd(absRepo, securityMdPath),
  };
}

export function verifyWithIndex(
  index: RepoIndex,
  reportMarkdown: string,
  reportSource = "<markdown>",
): VerificationReport {
  const extracted = extractClaimsFromMarkdown(reportMarkdown);

  // Read referenced non-indexed text files into a per-report map so shared `index.fileContents`
  // stays immutable and reachability counts cannot leak across reports in batch mode.
  const extraFileContents = new Map<string, string>();
  for (const p of extracted.filePaths) {
    if (index.files.has(p) && !index.fileContents.has(p)) {
      const abs = path.join(index.repoPath, p);
      try {
        const stat = fs.statSync(abs);
        if (stat.size <= MAX_FILE_BYTES) {
          extraFileContents.set(p, fs.readFileSync(abs, "utf-8"));
        }
      } catch {
        // Ignore unreadable file.
      }
    }
  }
  const scopedIndex: RepoIndex =
    extraFileContents.size > 0 ? { ...index, extraFileContents } : index;

  const results: ClaimResult[] = [
    ...verifyPaths(extracted, scopedIndex),
    ...verifySymbols(extracted, scopedIndex),
    ...verifySnippets(extracted, scopedIndex),
    ...verifyDependencies(extracted, scopedIndex),
    ...verifySecurityScope(extracted, scopedIndex),
    ...verifyReachability(extracted, scopedIndex),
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
    summary: summarizeVerificationResults(results),
  };
}

export function verifyReport(options: VerifyOptions): VerificationReport {
  const langReg = options.languageRegistry ?? createDefaultLanguageRegistry();
  const lockReg = options.lockfileRegistry ?? createDefaultLockfileRegistry();

  const index = buildRepoIndex(options.repoPath, langReg, lockReg, options.securityMdPath);
  return verifyWithIndex(index, options.reportMarkdown, options.reportSource ?? "<markdown>");
}
