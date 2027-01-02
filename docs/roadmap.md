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

## Planned Focus (`v0.9.0 → v1.0.0`)

- **Open Feedback Thread**: [#57](https://github.com/liuhaolin07/vulngate/issues/57) (`question`, `help wanted`)
- **Language & Schema Adapters**: SQL / Protobuf / GraphQL schemas (`#51`), Zig (`#70`), Lua (`#71`), PowerShell (`#72`), R (`#73`)
- **Lockfile & Manifest Adapters**: `.csproj` `<PackageReference>` (`#76`), Swift `Package.resolved` (`#74`), R `renv.lock` (`#75`), Terraform `.terraform.lock.hcl`, Foundry/Hardhat, Scala `build.sbt`
- **Verifiers & Extractors**: git-history renamed/moved file detection (`#52`), GitHub Actions workflow YAML & Dockerfile claim verification (`#56`)
- **Action, CLI & Reporters**: JUnit XML & GitLab Code Quality formatters (`#40`), `.vulngate.json` & batch support in `action.yml` (`#53`), `vulngate init` (`#54`)
- **Docs & Benchmark**: `README_ZH.md` (`#11`), anonymized real CVE & AI-slop benchmark pairs (`#6`), Terraform/Solidity/Scala ablation cases (`#78`)

Browse all open [`good first issue`](https://github.com/liuhaolin07/vulngate/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) and [`help wanted`](https://github.com/liuhaolin07/vulngate/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22) tasks on GitHub!
