# VulnGate Ablation Benchmark Suite

Reproducible evaluation across **36 paired reports (18 valid + 18 AI-slop)** spanning all **12 supported languages** (`TS/JS`, `Python`, `Go`, `Rust`, `Java`, `C/C++`, `PHP`, `Ruby`, `C#`, `Kotlin`, `Shell/Bash`, `Swift`) and all **7 lockfile ecosystems** (`npm`, `PyPI`, `Cargo`/`go.mod`, `Maven`/`Gradle`, `Composer`, `Gemfile.lock`, `Yarn Classic v1 & Berry`).

## Reproduce

```bash
npm run bench
# Or write machine-readable output:
npx tsx benchmark/run-benchmark.ts --json benchmark/results.json
```

Raw machine-readable output is committed in [results.json](results.json).

## Verified Results (2027-01-01, Node v24.16.0 / Windows)

### 1. Progressive Cumulative Ablation (`A0` → `A5`)

| Configuration | Valid False-Reject | Slop Recall | Delta Recall |
| --- | ---: | ---: | ---: |
| `A0: Path Exists Only` | 0 / 18 (0.0%) | 1 / 18 (5.6%) | baseline |
| `A1: + Line Bounds` | 0 / 18 (0.0%) | 3 / 18 (16.7%) | +11.1 pp |
| `A2: + Multi-Lang AST Symbols` | 0 / 18 (0.0%) | 9 / 18 (50.0%) | +33.3 pp |
| `A3: + Token-Overlap Snippets` | 0 / 18 (0.0%) | 10 / 18 (55.6%) | +5.6 pp |
| `A4: + Fabricated-Call Verifier` | 0 / 18 (0.0%) | 12 / 18 (66.7%) | +11.1 pp |
| **`A5: + Lockfiles (Full Gate)`** | **0 / 18 (0.0%)** | **18 / 18 (100.0%)** | **+33.3 pp** |

### 2. Leave-One-Out (LOO) Ablation from Full Gate

Every verification factor carries strictly positive unique marginal value:

| Removed Factor | Slop Recall | Missed When Removed | Unique Marginal Cases |
| --- | ---: | ---: | --- |
| `- path` | 17 / 18 (94.4%) | 1 | `slop-only-nonexistent-path` |
| `- line_bounds` | 17 / 18 (94.4%) | 1 | `slop-only-oob-line` |
| `- ast_symbol` | 12 / 18 (66.7%) | 6 | `slop-only-hallucinated-symbol`, `slop-c-hallucinated-symbol`, `slop-ruby-hash-hallucinated`, `slop-kotlin-hallucinated-method`, `slop-shell-hallucinated-func`, `slop-swift-hallucinated-method` |
| `- snippet_overlap` | 17 / 18 (94.4%) | 1 | `slop-fabricated-snippet` |
| `- fabricated_calls` | 16 / 18 (88.9%) | 2 | `slop-c-fabricated-body`, `slop-js-commonjs-fabricated-body` |
| `- dependency` | 12 / 18 (66.7%) | 6 | `slop-test-fixture-only`, `slop-java-log4shell-stale-version`, `slop-rust-wrong-crate-version`, `slop-php-stale-composer-version`, `slop-ruby-stale-gem-version`, `slop-yarn-stale-version` |

### 3. Bugs Surfaced & Fixed by Ablation

- **`BUILTIN_OWNER_PREFIXES` (`v0.5.0`)**: previously dropped `Headers.BypassHeaderValidationUnsafe()` even when the target repo defined `class Headers`. Moving ambiguous owners to repo-aware filtering lifted recall to `100%` with `0%` false rejects.
- **`ShellAdapter` false-heredoc & Allman braces (`v0.6.0`)**: previously `$((1 << shift_by))` arithmetic shifts and quoted `"cmd << EOF"` literals entered a false heredoc state that silently hid every subsequent function in the file, and next-line-brace `deploy_service()\n{` was skipped. Stripping non-redirect tokens while preserving real unquoted heredoc delimiters (including `<<-'SQL'`) and supporting next-line `{` fixed all three cases.

### 4. Policy & Batch Digest Requirements (6 / 6 PASS)

Verified `.vulngate.json` (`ignorePaths`, `ignoreSymbols`, `ignoreDependencies`, `extraOutOfScope`, `failOnRatio`), batch `dimensionBreakdown` / `topContradictedClaims`, and `ShellAdapter` Allman-style detection in batch mode — all **6 / 6 PASS**.

### 5. Scope & Reachability Warnings

19 / 36 cases also surface non-blocking `SECURITY.md` / test-fixture or zero-external-reference reachability hints so maintainers retain final judgment without inflating contradiction rates.
