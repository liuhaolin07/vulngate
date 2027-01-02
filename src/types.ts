export type ClaimStatus = "verified" | "contradicted" | "warning" | "unverified";

export type ClaimDimension =
  | "file_path"
  | "ast_symbol"
  | "code_snippet"
  | "dependency_version"
  | "security_scope"
  | "reachability";

export interface LineClaim {
  path: string;
  startLine: number;
  endLine?: number;
}

export interface SnippetClaim {
  language?: string;
  code: string;
  associatedPath?: string;
  associatedStartLine?: number;
}

export interface DependencyClaim {
  name: string;
  claimedVersion: string;
  raw: string;
  /** Explicitly named manifest path associated with this declaration (e.g. `packages/web/package.json`). */
  declaredIn?: string;
}

export interface ExtractedClaims {
  filePaths: string[];
  lineRefs: LineClaim[];
  symbols: string[];
  symbolBindings?: Record<string, string[]>;
  snippets: SnippetClaim[];
  dependencies: DependencyClaim[];
  cveIds: string[];
  cweIds: string[];
}

export interface SymbolInfo {
  name: string;
  qualifiedName: string;
  kind: "function" | "method" | "class" | "interface" | "const" | "type";
  filePath: string; // repo-relative POSIX path
  startLine: number;
  endLine: number;
  paramCount?: number;
}

export interface LanguageAdapter {
  readonly name: string;
  readonly extensions: readonly string[];
  extractSymbols(content: string, relativePath: string): SymbolInfo[];
}

export interface LockfileDependency {
  name: string;
  version: string;
  sourceFile: string;
  ecosystem: "npm" | "python" | "go" | "cargo" | "other";
}

export interface LockfileAdapter {
  readonly name: string;
  readonly filenames: readonly string[];
  parse(content: string, relativePath: string): LockfileDependency[];
}

export interface ClaimResult {
  dimension: ClaimDimension;
  status: ClaimStatus;
  claim: string;
  message: string;
  evidence?: Record<string, unknown>;
}

export interface VerificationSummary {
  totalClaims: number;
  verified: number;
  contradicted: number;
  warnings: number;
  unverified: number;
  contradictionRatio: number;
  triageHint:
    | "looks_grounded"
    | "needs_clarification"
    | "high_contradiction_rate"
    | "insufficient_evidence"
    | "no_checkable_claims";
}

export interface VerificationReport {
  toolVersion: string;
  repoPath: string;
  reportSource: string;
  indexedFiles: number;
  indexedSymbols: number;
  indexedDependencies: number;
  extracted: ExtractedClaims;
  results: ClaimResult[];
  summary: VerificationSummary;
}
