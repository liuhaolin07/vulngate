# Changelog

All notable changes to VulnGate are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and Semantic Versioning.

## [0.8.4] - 2027-01-02

### Added
- **Zero-setup 30-second offline demo (`npx vulngate demo`)** (`src/demo.ts`, `src/cli.ts`, `src/index.ts`, `tests/demo.test.ts`): generates a self-contained sample repository plus 3 offline reports — grounded (`looks_grounded`), hallucinated slop (`high_contradiction_rate`), and unverifiable (`insufficient_evidence` / `no_checkable_claims`) — and prints a side-by-side verification summary. Pass `--out-dir <dir>` to keep the generated files for inspection.

## [0.8.3] - 2027-01-02

### Fixed
- **Per-claim multi-file ↔ symbol bindings** (`src/types.ts`, `src/extractor/markdown-extractor.ts`, `src/verifiers/verifiers.ts`): added clause-level `symbolBindings` (plus `defines`/`declares`/`exports` prose triggers) so swapped declarations (e.g., `` `src/a.ts` defines `betaName`, `src/b.ts` defines `alphaName` ``) are caught as `file_symbol_mismatch` (`contradicted`) instead of passing against the union of all claimed files.
- **Full SemVer range checking via `semver`** (`package.json`, `src/verifiers/verifiers.ts`): replaced hand-rolled range parser with the `semver` package so `1.x`, `~1`, `^1.2.0 || ^2.0.0`, `1.0.0 - 2.0.0`, and prereleases match standard npm semantics.

### Changed
- **Streamlined `README.md`** and migrated the full 15×12 ecosystem matrix, ablation tables, and integration details to `docs/ecosystems-and-benchmarks.md`.

## [0.8.2] - 2027-01-02

### Fixed
- **File ↔ symbol cross-check** (`src/verifiers/verifiers.ts`): marks `ast_symbol` claims as `contradicted` (`mismatch: "file_symbol_mismatch"`) when a symbol exists elsewhere in the repo but is neither defined in nor referenced by any claimed source file.
- **Unified `summarizeVerificationResults()` + `insufficient_evidence` verdict** (`src/types.ts`, `src/verifiers/verifiers.ts`, `src/engine.ts`, `src/policy.ts`, `src/reporters/markdown.ts`): eliminated duplicated summary logic and stopped returning `looks_grounded` when all claims are `unverified`.
- **Semver range compatibility** (`src/verifiers/verifiers.ts`): when a manifest declares a range (e.g. `^1.2.0`, `~1.2.0`, `>=1.2.0`) and no exact lockfile pin contradicts the claimed version (`1.3.0`), returns `unverified` instead of a false `contradicted`.
- **Scoped npm package ignores** (`src/policy.ts`): switched `r.claim.split("@")[0]` to `lastIndexOf("@")` so `ignoreDependencies: ["@scope/pkg"]` properly ignores `@scope/pkg@1.2.3`.

## [0.8.1] - 2027-01-02

### Fixed
- **Synced `TOOL_VERSION` with `package.json`** (`src/engine.ts`): updated stale `"0.7.0"` → `"0.8.1"` and added a contract test in `tests/adapter-contract.test.ts` so `TOOL_VERSION` can never drift from `package.json` again.
- **Terraform/Solidity/Scala prose symbol extraction** (`src/extractor/markdown-extractor.ts`): added `resource`, `module`, `contract`, `modifier`, and `trait` to `PROSE_BACKTICK_SYM_RE` and `PROSE_CODE_SHAPE_SYM_RE` so hallucinated Terraform resource names (e.g., ``resource `aws_s3_phantom_backdoor_xyz` ``) are extracted and caught.

## [0.8.0] - 2027-01-02

### Added
- **Terraform / HCL symbol adapter** (`src/languages/terraform.ts`): supports `.tf` resources, modules, data sources, variables, outputs, and locals, contributed by `@atharvmantri` (`#66`, closes `#50`).
- **Solidity symbol adapter** (`src/languages/solidity.ts`): supports `.sol` contracts, interfaces, libraries, functions, modifiers, and events, contributed by `@atharvmantri` (`#67`, closes `#38`).
- **Scala symbol adapter** (`src/languages/scala.ts`): supports `.scala` / `.sc` objects, classes, traits, case classes, and `def` methods, contributed by `@atharvmantri` (`#68`, closes `#37`).
- **MCP `vulngate_batch_triage` tool** (`src/mcp.ts`): exposes single-pass directory batch triage over stdio MCP with `--allow-root` sandboxing on all paths, contributed by `@rajatkolhapure` (`#69`, closes `#55`).
- **Expanded `.github/PULL_REQUEST_TEMPLATE.md`**: adds adapter and security checklist, contributed by `@Song-d-s` (`#80`, closes `#79`).

### Fixed
- **Scala CLI `.sc` extraction & mixed-case Go module tests** (`src/extractor/markdown-extractor.ts`, `tests/`): adds `sc` after `scss` in `KNOWN_EXTS` so `build.sc` paths are extracted cleanly, plus regression coverage for mixed-case Go modules (`github.com/BurntSushi/toml@1.4.0`) and email/IP non-FP controls, contributed by `@Blessing-co` (`#81`, closes `#77`).

## [0.7.0] - 2027-01-01

### Added
- **Dart / Flutter lockfile adapter** (`src/lockfiles/dart.ts`): zero-dependency support for `pubspec.lock` (`hosted` vs `sdk`/`path`/`git`) and `pubspec.yaml` constraints, contributed by `@atharvmantri` (`#59`, closes `#35`).
- **Elixir Mix lockfile adapter** (`src/lockfiles/elixir.ts`): zero-dependency support for `mix.lock` (using the Hex package atom for aliased lock keys) and `mix.exs` (`defp deps do ... end` and inline `deps: [...]`), contributed by `@atharvmantri` (`#60`, closes `#34`).
- **Deno lockfile adapter** (`src/lockfiles/deno.ts`): zero-dependency support for `deno.json` / `deno.jsonc` (`npm:`/`jsr:` imports, comment/trailing-comma stripping) and `deno.lock` v3 & v4 (with npm peer-suffix stripping), contributed by `@atharvmantri` (`#61`, closes `#36`).
- **.NET NuGet lockfile adapter** (`src/lockfiles/nuget.ts`): zero-dependency support for `packages.lock.json` (across target frameworks, skipping project refs) and `Directory.Packages.props` (`<PackageVersion>` with comment/`$(Prop)`/`*` guards), contributed by `@atharvmantri` (`#62`, closes `#21`).
- **C/C++ dependency adapter** (`src/lockfiles/cpp.ts`): zero-dependency support for `vcpkg.json` (`version>=` & overrides), `conanfile.txt` (`[requires]`, skipping ranges & `[tool_requires]`), and `CMakeLists.txt` (`FetchContent_Declare` `GIT_TAG` pins & `find_package`, skipping `${VAR}`, branches, and commit SHAs), contributed by `@atharvmantri` (`#63`, closes `#49`).
- **46-case full-coverage ablation benchmark** (`benchmark/run-benchmark.ts`, `benchmark/results.json`): expands evaluation across **all 12 languages & 12 lockfile ecosystems** (`0/23` valid false rejects, `1/23 → 23/23` slop recall, strictly positive LOO marginal value on every factor, `6/6` policy & batch digest checks PASS).

### Fixed
- **PascalCase / mixed-case `pkg@version` extraction** (`src/extractor/markdown-extractor.ts`): widened `PKG_AT_VER_RE` to allow uppercase letters so NuGet packages (`Newtonsoft.Json@13.0.3`, `Serilog@3.1.1`) and mixed-case Go module paths are extracted and verified end-to-end; added `dart`, `exs`, `ex`, `jsonc`, and `props` to `KNOWN_EXTS`.

## [0.6.0] - 2027-01-01

### Added
- **Kotlin symbol adapter** (`src/languages/kotlin.ts`): supports `.kt`/`.kts` classes, data/sealed/enum classes, objects, interfaces, `fun`/`suspend fun`, companion objects, and annotations, contributed by `@uniplanck` (`#33`, closes `#22`).
- **Shell / Bash symbol adapter** (`src/languages/shell.ts`): supports `.sh`/`.bash` `function name {`, `function name() {`, POSIX `name() {`, and next-line-brace `name()\n{`, skipping comments and heredoc bodies, contributed by `@SaltGardenia` (`#44`, closes `#39`).
- **Swift symbol adapter** (`src/languages/swift.ts`): supports `.swift` classes, structs, actors, enums, protocols, extensions, and functions/methods while skipping nested block comments, raw/multiline/interpolated strings, and extended regex literals, contributed by `@Beehtrix` (`#42`, closes `#23`).
- **CI cookbook** (`docs/ci-cookbook.md`): copy-paste recipes for Issue Forms + VulnGate Action, `.vulngate.json` policy, and scheduled batch triage, contributed by `@hamim7xa-eng` (`#45`, closes `#41`); updated pinned snippets to `v0.6.0`.
- **36-case full-coverage ablation benchmark** (`benchmark/run-benchmark.ts`, `benchmark/results.json`): expands evaluation from 9 languages / 6 lockfiles to **all 12 supported languages & 7 lockfile ecosystems** (`0/18` valid false rejects, `1/18 → 18/18` slop recall, strictly positive LOO marginal value on every factor) plus **6/6** `.vulngate.json` policy & batch digest checks.

### Fixed
- **SwiftAdapter regex, line-number, and nested-scope edge cases** (`src/languages/swift.ts`, `tests/swift-adapter.test.ts`): preserved physical newlines after trailing backslash escapes, skipped `#` line comments inside multiline extended regex literals, recognized `(?#` comments only outside character classes, handled bare-slash regex literals, parsed same-line member declarations (`struct Parser { func check() {} }`) in source order, and kept local functions inside method bodies out of enclosing type namespaces — follow-up fixes by `@Beehtrix` (`3221042`).
- **ShellAdapter false-heredoc & Allman braces** (`src/languages/shell.ts`): stripped quotes, inline `#` comments, and `$(( ... ))` arithmetic expansions (while preserving unquoted heredoc redirections including `<<-'SQL'`) so bit-shifts like `$((1 << shift_by))` and quoted `"cmd << EOF"` no longer swallow subsequent functions; added next-line-brace `name()\n{` support and ignored `<<<` here-strings.

## [0.5.0] - 2027-01-01

### Added
- **Yarn lockfile adapter** (`src/lockfiles/yarn.ts`): zero-dependency support for both Yarn Classic (v1) and Yarn Berry (v2/v3/v4) `yarn.lock`, scoped/multi-range descriptors, skipping `workspace:`/`link:`/`patch:`/`__metadata` entries (`#43`).
- **Declarative `.vulngate.json` policy engine** (`src/policy.ts`): auto-discovered or passed via `--policy <file>` on `verify` and `batch`; supports `failOnRatio`, `ignorePaths` (suppressing `file_path` and `security_scope`), `ignoreSymbols`, `ignoreDependencies`, and `extraOutOfScope` warnings (`#43`).
- **Batch triage digest analytics** (`src/batch.ts`): adds `dimensionBreakdown` and `topContradictedClaims` across AI-slop waves to JSON, Markdown, and Terminal outputs; exported `renderBatchMarkdown`, `renderBatchTerminal`, `renderBatchSarif`, `BatchTriageReport`, `YarnLockfileAdapter`, and policy helpers from `src/index.ts` (`#43`).
- **28-case progressive & Leave-One-Out (LOO) ablation benchmark** (`benchmark/run-benchmark.ts`, `benchmark/results.json`): covers all 9 supported languages & 6 lockfile ecosystems (`0/14` valid FP, `1/14 → 14/14` slop recall, strictly positive LOO marginal value on every factor) (`#31`, `#32`).
- **Ruby/RDoc `Class#method` & PHP `Namespace\Class` extraction** (`src/extractor/markdown-extractor.ts`): extracts real GHSA notations like `Rack::Directory#get` and `GuzzleHttp\Client` with tail-2-segment matching and guarded generic leaf fallback (`#32`).

### Fixed
- **Repo-aware ambiguous builtin filtering** (`src/extractor/markdown-extractor.ts`, `src/verifiers/verifiers.ts`): only skips `Headers`/`Request`/`Response`/`Buffer`/`Error`/`File` prefixes when the target repository does not define that owner class (`#31`).
- **Rust `impl ... for crate::sub::Type`** (`src/languages/rust.ts`): attributes methods to `Type` instead of `crate` (`#32`).

## [0.4.1] - 2027-01-01

### Fixed
- **Markdown extractor accuracy** (`src/extractor/markdown-extractor.ts`): ordered `KNOWN_EXTS` longest-first with tail boundary on `BLOB_URL_RE` (fixes `.cs`/`.tsx`/`.kts` truncation), widened `FENCED_BLOCK_RE` to support ```` ```c# ```` / ```` ```c++ ```` / info-strings without desynchronizing subsequent fences, isolated `nearBefore` across `### PoC`/`Impact`/`Mitigation` headings, skipped `text`/`log`/`ps1` blocks, and expanded stdlib filters (`codecs`, `File`, `parse_url`, `expand_path`, etc.) (`#29`).
- **Multi-language symbol extraction** (`src/languages/ts-js.ts`, `python.ts`, `go.ts`, `java.ts`): added CommonJS/prototype/`exports` function assignments, class arrow properties, `enum`/`namespace`, multi-line Python `def` (fixing trailing-comma param count), multi-line Go `func`, and Java package-private methods with nested-class brace-depth tracking (`#29`).
- **npm self-versioning & mismatch ordering** (`src/lockfiles/npm.ts`, `src/verifiers/verifiers.ts`): indexed root `package.json` `name`/`version`, skipped local/non-registry specs (`file:`, `link:`, `workspace:`, `git+`, `http(s)://`), sorted root manifests ahead of nested lockfile entries, and aligned `verifyReachability` bare-name fallback (`#29`).
- **Public API exports** (`src/index.ts`): exported `verifyWithIndex`, `RepoIndex`, `verifyReportsBatch`, `PhpAdapter`, `RubyAdapter`, `CSharpAdapter`, `ComposerLockfileAdapter`, and `RubyLockfileAdapter` (`#29`).

## [0.4.0] - 2027-01-01

### Added
- **Zero-dependency stdio MCP server** (`src/mcp.ts`, `vulngate mcp [--allow-root <dir>]`): exposes `vulngate_verify_report` and `vulngate_verify_file` over JSON-RPC 2.0 (`protocolVersion: 2024-11-05`) with optional `--allow-root` directory sandboxing (`#26`).
- **Ruby `Gemfile.lock` dependency adapter** (`src/lockfiles/ruby.ts`): parses exact 4-space pinned entries under `GEM` → `specs:` (including platform-qualified versions), deduplicates multi-block locks, ignores 6-space sub-dependencies & non-`GEM` sections, and handles CRLF safely, contributed by `@alessiocapelli9-max` (`#25`, closes `#20`).
- **Single-pass batch triage mode** (`src/batch.ts`, `vulngate batch`): exports `verifyWithIndex()` in `src/engine.ts`, indexes a repository once for an entire directory of reports, ranks highest-contradiction reports first, adds `--fail-on-ratio <0-1>`, and exports combined SARIF 2.1.0 with deduplicated `rules` (`#27`).

## [0.3.0] - 2027-01-01

### Added
- **PHP symbol adapter** (`src/languages/php.ts`): extracts `abstract`/`final`/`readonly` classes, interfaces, traits, enums, methods, and top-level functions with PSR-12 next-line `{` scope tracking (`#15`, closes `#2`).
- **PHP Composer dependency adapter** (`src/lockfiles/composer.ts`): parses `composer.lock` (`packages`/`packages-dev`, normalizing leading `v`) and `composer.json` (`require`/`require-dev`, skipping platform constraints safely without filtering `phpunit/phpunit`) (`#16`, closes `#5`).
- **Ruby symbol adapter** (`src/languages/ruby.ts`): extracts nested modules, classes, class/instance methods (including `?`/`!`/`=` suffixes), and top-level `def` functions with balanced `end` tracking (`#18`, closes `#3`).
- **C# symbol adapter** (`src/languages/csharp.ts`): extracts classes, records (including primary-constructor single-line records), structs, interfaces, enums, and generic/`async`/expression-bodied (`=>`) methods (`#19`, closes `#10`).
- **Multi-segment dependency & `::` call extraction** (`src/extractor/markdown-extractor.ts`): supports Composer `vendor/pkg@version`, Go `host/org/repo@version`, and normalized `Class::method` calls across PHP/C++/Rust (`#17`).
- **18-case multi-language ablation benchmark** (`benchmark/run-benchmark.ts`): expands coverage to 7 languages & 5 lockfile ecosystems (0/9 valid false rejects, 1/9 → 9/9 slop recall) (`#17`, `Refs #6`).

### Fixed
- **npm OIDC Trusted Publishing workflow** (`.github/workflows/publish.yml`): upgraded Node 22 (`npm 10.9.9`) → Node 24 (`npm 11.21.3`) + `npm@latest` (`#13`) and normalized all 106 `package-lock.json` resolved tarball URLs to `https://registry.npmjs.org/` (`#14`).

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
