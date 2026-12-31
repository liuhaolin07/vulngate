# Changelog

All notable changes to VulnGate are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and Semantic Versioning.

## [0.2.1] - 2026-12-31

### Changed
- **Published to npm** as `vulngate` (`npx vulngate` / `npm install -g vulngate`).
- Normalized `repository.url` in `package.json` to `git+https://github.com/liuhaolin07/vulngate.git` to eliminate the `npm publish` normalization warning.
- Updated `README.md` with npm version badge, `npx vulngate` Quick Start (English & Chinese), and pinned Action example to `v0.2.1`.

## [0.2.0] - 2026-12-31

### Added
- **C/C++ symbol adapter** (`src/languages/c-cpp.ts`): extracts free functions, inline header functions, header prototypes, `typedef struct { ... } Alias;`, classes, inline methods, out-of-line `Class::method` definitions, and function-like macros while skipping comments and string literals (`#7`, closes `#1`).
- **Maven & Gradle dependency adapter** (`src/lockfiles/maven-gradle.ts`): parses `pom.xml` (including `<properties>` `${...}` interpolation), `build.gradle`, and `build.gradle.kts` coordinates (`#8`, closes `#4`).
- **Cross-language fabricated-body call verification** in `verifySnippets()` (`src/verifiers/verifiers.ts`): detects multi-line snippets that reuse a real function signature while inventing absent call expressions (such as `strcpy()` / `system()`).
- **Idempotent GitHub Action comments** (`src/action.ts`): updates an existing `<!-- vulngate-fact-check -->` comment via `PATCH` instead of posting duplicates on issue edits/re-labels (`#8`).
- **Plugin registry contract tests** (`tests/adapter-contract.test.ts`): enforces unique names, normalized non-overlapping extensions/filenames, and empty-input safety across all 6 language and 4 lockfile adapters (`#8`).
- **16-case multi-language ablation benchmark** (`benchmark/run-benchmark.ts`): compares Naive Path-Only baseline against VulnGate Full 6-Dimension across TS/JS, Python, Go, Rust, Java, and C/C++ (0/8 false rejects, 1/8 → 8/8 slop recall) (`#8`).
- **npm Trusted Publishing (OIDC) workflow** (`.github/workflows/publish.yml`) with `--provenance` (`#8`).

## [0.1.0] - 2026-12-30

### Added
- Core 6-dimension deterministic fact-checking engine (file paths + git history, multi-language AST symbols, semantic-weighted snippet similarity, lockfile versions, `SECURITY.md` scope, non-test reachability hints).
- Built-in adapters for TS/JS (TypeScript Compiler API), Python, Go, Rust, Java, npm/pnpm, Python (`requirements.txt`/`pyproject.toml`/`uv.lock`/`poetry.lock`), Cargo, and `go.mod`.
- Self-contained composite GitHub Action (`action.yml`) with CI smoke test, CLI, programmatic SDK, Markdown card, and SARIF 2.1.0 export.
