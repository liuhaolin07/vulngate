# VulnGate Roadmap & Contributor Backlog

VulnGate is structured around clean plugin interfaces (`LanguageAdapter`, `LockfileAdapter`, and benchmark fixtures) so community contributors can expand language and ecosystem coverage independently.

> **Have feedback on `v0.7.0 → v1.0.0` triage policy and priorities?** Share your thoughts in our pinned RFC **[#57 — Roadmap & Triage Policy Feedback](https://github.com/liuhaolin07/vulngate/issues/57)** or [GitHub Discussions](https://github.com/liuhaolin07/vulngate/discussions)!

## Shipped Milestones

- **v0.1.0 (2026-12-30)** — 6-dimension deterministic fact-checking engine, JS/TS + Python + Go + Rust + Java AST adapters, npm/pnpm/Python/Cargo/go.mod lockfile verifiers, GitHub blob permalink & stack-trace & diff extraction, `SECURITY.md` out-of-scope parser, Markdown/CLI/JSON/SARIF reporters, composite GitHub Action.
- **v0.2.0 – v0.2.1 (2026-12-31, npm)** — C/C++ symbol adapter (`#7`), Maven/Gradle adapter with `<properties>` interpolation (`#8`), fabricated-body call verification, idempotent Action comment upserting, plugin contract tests, 16-case multi-language ablation benchmark, and verified npm OIDC Trusted Publishing + Sigstore provenance.
- **v0.3.0 (2027-01-01, npm)** — PHP (`#15`), Composer (`#16`), Ruby (`#18`), and C# (`#19`) adapters (9 languages × 5 lockfile ecosystems), multi-segment dependency & `::` symbol extraction, and 18-case ablation benchmark (`#17`).
- **v0.4.0 – v0.4.1 (2027-01-01, npm)** — Zero-dependency stdio MCP server (`vulngate mcp`, `#26`), Ruby `Gemfile.lock` adapter (`#25`, thanks `@alessiocapelli9-max`), single-pass batch triage (`vulngate batch`, `#27`), and real-world 11-repo / 33-GHSA accuracy fixes (`#29`).
- **v0.5.0 (2027-01-01, npm)** — Zero-dependency Yarn lockfile adapter (Classic v1 & Berry v2–v4), declarative `.vulngate.json` policy engine, batch triage digest analytics (`#43`), 28-case progressive/LOO ablation benchmark (`#31`, `#32`), repo-aware ambiguous builtin filtering, Ruby `Class#method` & PHP `Namespace\Class` extraction, and Rust `impl ... for crate::sub::Type` fix.
- **v0.6.0 (2027-01-01, npm)** — **12 languages & 7 lockfile ecosystems**: Kotlin (`#33`, thanks `@uniplanck`), Shell/Bash (`#44`, thanks `@SaltGardenia`), Swift (`#42` + regex/line/nested-scope follow-ups `#48`, thanks `@Beehtrix`), CI cookbook (`#45`, thanks `@hamim7xa-eng`), 36-case full-coverage ablation benchmark (`0/18` FP, `18/18` recall) + 6/6 policy/batch checks, and ShellAdapter false-heredoc / Allman-brace fix (`#47`).
- **v0.7.0 (2027-01-01, npm)** — **12 languages & 12 lockfile ecosystems**: Dart / Flutter (`#59`), Elixir Mix (`#60`), Deno (`#61`), .NET NuGet (`#62`), and C/C++ `vcpkg.json`/`conanfile.txt`/`CMakeLists.txt` (`#63`, thanks `@atharvmantri`), PascalCase `PKG_AT_VER_RE` extraction fix (`#64`), and **46-case full-coverage ablation benchmark (`0/23` FP, `23/23` recall) + 6/6 policy/batch checks**.
- **v0.8.0 (2027-01-02, npm)** — **15 languages & 12 lockfile ecosystems**: Terraform/HCL `.tf` (`#66`), Solidity `.sol` (`#67`), Scala `.scala`/`.sc` (`#68`, thanks `@atharvmantri`), MCP `vulngate_batch_triage` (`#69`, thanks `@rajatkolhapure`), expanded PR template (`#80`, thanks `@Song-d-s`), and `.sc` `KNOWN_EXTS` + mixed-case Go module tests (`#81`, thanks `@Blessing-co`) (**123 passed**).
- **v0.8.1 – v0.8.4 (2027-01-02, npm)** — `TOOL_VERSION` alignment, clause-level file ↔ symbol binding, `semver` range checks, `insufficient_evidence`, scoped npm ignores, `npx vulngate demo` 3-sample offline walkthrough, `docs/SHOWCASE.md`, and README terminal GIF (`#93`/`#94`/`#95`).
- **Unpublished `main` (`b482b92`, queued for next release)** — Batch reachability isolation (`#96` / `#98`), monorepo explicit `package.json` scoping (`#97` / `#99`), Terraform `.terraform.lock.hcl` adapter — **13 lockfile ecosystems** (`#83` / `#100`, thanks `@techkayacodes`), and `unverified` handling for symbols bound to size-skipped files (`#102` / `#104`) (**145 passed**).

## Planned Focus (`v0.9.0 → v1.0.0`)

- **Open Feedback Thread**: [#57](https://github.com/liuhaolin07/vulngate/issues/57) (`question`, `help wanted`)
- **Strategy (50/50 dual-track with DocFence)**: we have **stopped proactively stacking niche language and lockfile adapters**. Core effort goes into deterministic correctness, transparent coverage, large-repo performance, and maintainer triage evaluation.
- **Core Correctness, Performance & Transparency**:
  - [#105](https://github.com/liuhaolin07/vulngate/issues/105) — Cache `checkGitHistoricalPath()` lookups & add per-report query budget (input-size limits evaluated separately)
  - [#106](https://github.com/liuhaolin07/vulngate/issues/106) — Verification Coverage breakdown distinguishing discovered, parsed, and skipped files (plus reasons; never conflate file existence with inspected content)
  - [#101](https://github.com/liuhaolin07/vulngate/issues/101) — Reject missing or non-directory `--repo` before issuing factual verdicts
  - [#103](https://github.com/liuhaolin07/vulngate/issues/103) — Compare `--fail-on-ratio` against the unrounded fraction of checked claims
  - [#89](https://github.com/liuhaolin07/vulngate/issues/89) — Structured linked-claim verification model (`commit -> file -> symbol -> line -> snippet`)
  - [#90](https://github.com/liuhaolin07/vulngate/issues/90) — Version-aware verification (`--ref <tag|sha>`), Historical Match, and Ambiguous statuses
  - [#91](https://github.com/liuhaolin07/vulngate/issues/91) — L1–L4 parser capability grading & optional Tree-sitter backend for top 5 languages
  - [#92](https://github.com/liuhaolin07/vulngate/issues/92) — Anonymized historical-report benchmark measuring maintainer triage time saved
- **Deferred / Split Evaluation**: generalizing manifest-scoped dependency checks beyond `package.json` (`#97`) to Cargo/Python/Go/workspace root lockfiles and per-report input-size guardrails will be scoped separately.
- **Community-Only Backlog (`good first issue` / `help wanted`)**:
  - Language & schema adapters: SQL/Protobuf/GraphQL (`#51`), Zig (`#70`), Lua (`#71`), PowerShell (`#72`), R (`#73`)
  - Lockfile & manifest adapters: `.csproj` `<PackageReference>` (`#76`), Swift `Package.resolved` (`#74`), R `renv.lock` (`#75`), Foundry/Hardhat (`#84`), Scala `build.sbt` (`#85`)
  - Verifiers, CLI, Action, Reporters & Docs: renamed/moved file detection (`#52`), workflow YAML/Dockerfile (`#56`), JUnit XML & GitLab Code Quality (`#40`), `.vulngate.json` & batch in `action.yml` (`#53`), `vulngate init` (`#54`), `README_ZH.md` (`#11`), benchmark expansions (`#6`, `#78`)

Browse all open [`good first issue`](https://github.com/liuhaolin07/vulngate/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) and [`help wanted`](https://github.com/liuhaolin07/vulngate/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22) tasks on GitHub!
