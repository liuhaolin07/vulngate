# VulnGate Ablation Benchmark Suite

Reproducible evaluation across **28 paired reports (14 valid + 14 AI-slop)** spanning all **9 supported languages** (`TS/JS`, `Python`, `Go`, `Rust`, `Java`, `C/C++`, `PHP`, `Ruby`, `C#`) and all **6 lockfile ecosystems** (`npm`, `PyPI`, `Cargo`/`go.mod`, `Maven`/`Gradle`, `Composer`, `Gemfile.lock`).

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
| `A0: Path Exists Only` | 0 / 14 (0.0%) | 1 / 14 (7.1%) | baseline |
| `A1: + Line Bounds` | 0 / 14 (0.0%) | 3 / 14 (21.4%) | +14.3 pp |
| `A2: + Multi-Lang AST Symbols` | 0 / 14 (0.0%) | 6 / 14 (42.9%) | +21.4 pp |
| `A3: + Token-Overlap Snippets` | 0 / 14 (0.0%) | 7 / 14 (50.0%) | +7.1 pp |
| `A4: + Fabricated-Call Verifier` | 0 / 14 (0.0%) | 9 / 14 (64.3%) | +14.3 pp |
| **`A5: + Lockfiles (Full Gate)`** | **0 / 14 (0.0%)** | **14 / 14 (100.0%)** | **+35.7 pp** |

### 2. Leave-One-Out (LOO) Ablation from Full Gate

Every verification factor carries strictly positive unique marginal value:

| Removed Factor | Slop Recall | Missed When Removed | Unique Marginal Cases |
| --- | ---: | ---: | --- |
| `- path` | 13 / 14 (92.9%) | 1 | `slop-only-nonexistent-path` |
| `- line_bounds` | 13 / 14 (92.9%) | 1 | `slop-only-oob-line` |
| `- ast_symbol` | 11 / 14 (78.6%) | 3 | `slop-only-hallucinated-symbol`, `slop-c-hallucinated-symbol`, `slop-ruby-hash-hallucinated` |
| `- snippet_overlap` | 13 / 14 (92.9%) | 1 | `slop-fabricated-snippet` |
| `- fabricated_calls` | 12 / 14 (85.7%) | 2 | `slop-c-fabricated-body`, `slop-js-commonjs-fabricated-body` |
| `- dependency` | 9 / 14 (64.3%) | 5 | `slop-test-fixture-only`, `slop-java-log4shell-stale-version`, `slop-rust-wrong-crate-version`, `slop-php-stale-composer-version`, `slop-ruby-stale-gem-version` |

This ablation caught a real false-negative bug: `BUILTIN_OWNER_PREFIXES` previously dropped `Headers.BypassHeaderValidationUnsafe()` at extraction time even when the target repository literally defined `class Headers`. Moving ambiguous owners (`Headers`, `Request`, `Response`, `Buffer`, `Error`, `File`, etc.) to repo-aware filtering in `verifySymbols()` lifted recall from `12/13 (92.3%)` → **`13/13 (100.0%)`** (now **`14/14 (100.0%)`** after adding Ruby/RDoc `Class#method` paired cases) while keeping `0/14 (0.0%)` valid false rejects.

### 3. Scope & Reachability Warnings

16 / 28 cases also surface non-blocking `SECURITY.md` / test-fixture or zero-external-reference reachability hints so maintainers retain final judgment without inflating contradiction rates.
