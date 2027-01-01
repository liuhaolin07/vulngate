# VulnGate Ablation Benchmark Suite

Reproducible evaluation across **46 paired reports (23 valid + 23 AI-slop)** spanning all **12 supported languages** (`TS/JS`, `Python`, `Go`, `Rust`, `Java`, `C/C++`, `PHP`, `Ruby`, `C#`, `Kotlin`, `Shell/Bash`, `Swift`) and all **12 lockfile ecosystems** (`npm`, `PyPI`, `Cargo`/`go.mod`, `Maven`/`Gradle`, `Composer`, `Gemfile.lock`, `Yarn Classic v1 & Berry`, `Dart/Flutter`, `Elixir Mix`, `Deno`, `.NET NuGet`, `C/C++ vcpkg/Conan/CMake`).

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
| `A0: Path Exists Only` | 0 / 23 (0.0%) | 1 / 23 (4.3%) | baseline |
| `A1: + Line Bounds` | 0 / 23 (0.0%) | 3 / 23 (13.0%) | +8.7 pp |
| `A2: + Multi-Lang AST Symbols` | 0 / 23 (0.0%) | 9 / 23 (39.1%) | +26.1 pp |
| `A3: + Token-Overlap Snippets` | 0 / 23 (0.0%) | 10 / 23 (43.5%) | +4.3 pp |
| `A4: + Fabricated-Call Verifier` | 0 / 23 (0.0%) | 12 / 23 (52.2%) | +8.7 pp |
| **`A5: + Lockfiles (Full Gate)`** | **0 / 23 (0.0%)** | **23 / 23 (100.0%)** | **+47.8 pp** |

### 2. Leave-One-Out (LOO) Ablation from Full Gate

Every verification factor carries strictly positive unique marginal value:

| Removed Factor | Slop Recall | Missed When Removed | Unique Marginal Cases |
| --- | ---: | ---: | --- |
| `- path` | 22 / 23 (95.7%) | 1 | `slop-only-nonexistent-path` |
| `- line_bounds` | 22 / 23 (95.7%) | 1 | `slop-only-oob-line` |
| `- ast_symbol` | 17 / 23 (73.9%) | 6 | `slop-only-hallucinated-symbol`, `slop-c-hallucinated-symbol`, `slop-ruby-hash-hallucinated`, `slop-kotlin-hallucinated-method`, `slop-shell-hallucinated-func`, `slop-swift-hallucinated-method` |
| `- snippet_overlap` | 22 / 23 (95.7%) | 1 | `slop-fabricated-snippet` |
| `- fabricated_calls` | 21 / 23 (91.3%) | 2 | `slop-c-fabricated-body`, `slop-js-commonjs-fabricated-body` |
| `- dependency` | 12 / 23 (52.2%) | 11 | `slop-test-fixture-only`, `slop-java-log4shell-stale-version`, `slop-rust-wrong-crate-version`, `slop-php-stale-composer-version`, `slop-ruby-stale-gem-version`, `slop-yarn-stale-version`, `slop-dart-stale-pub-version`, `slop-elixir-stale-alias-version`, `slop-deno-stale-peer-version`, `slop-nuget-stale-pascalcase`, `slop-cpp-stale-cmake-version` |

### 3. Bugs Surfaced & Fixed by Ablation

- **`BUILTIN_OWNER_PREFIXES` (`v0.5.0`)**: previously dropped `Headers.BypassHeaderValidationUnsafe()` even when the target repo defined `class Headers`. Moving ambiguous owners to repo-aware filtering lifted recall to `100%` with `0%` false rejects.
- **`ShellAdapter` false-heredoc & Allman braces (`v0.6.0`)**: previously `$((1 << shift_by))` arithmetic shifts and quoted `"cmd << EOF"` literals entered a false heredoc state that silently hid every subsequent function in the file, and next-line-brace `deploy_service()\n{` was skipped.
- **PascalCase `PKG_AT_VER_RE` extraction (`v0.7.0`)**: previously `PKG_AT_VER_RE` only matched lowercase names, silently dropping real NuGet claims like `Newtonsoft.Json@13.0.3` and `Serilog@3.0.0` (and mixed-case Go module paths). Widening the character class to `[A-Za-z]` lifted NuGet end-to-end verification from `0/3` → **`3/3`** with `0/22` valid false rejects.

### 4. Policy & Batch Digest Requirements (6 / 6 PASS)

Verified `.vulngate.json` (`ignorePaths`, `ignoreSymbols`, `ignoreDependencies`, `extraOutOfScope`, `failOnRatio`), batch `dimensionBreakdown` / `topContradictedClaims`, and `ShellAdapter` Allman-style detection in batch mode — all **6 / 6 PASS**.

### 5. Scope & Reachability Warnings

23 / 46 cases also surface non-blocking `SECURITY.md` / test-fixture or zero-external-reference reachability hints so maintainers retain final judgment without inflating contradiction rates.
