# VulnGate Roadmap & `good first issue` Backlog

VulnGate is structured around clean plugin interfaces (`LanguageAdapter`, `LockfileAdapter`, and benchmark fixtures) so community contributors can expand language and ecosystem coverage independently.

## Upcoming Milestones

- **v0.1.0 (Shipped — 2026-12-30)** — 6-dimension deterministic fact-checking engine, JS/TS + Python + Go + Rust + Java AST adapters, npm/pnpm/Python/Cargo/go.mod lockfile verifiers, GitHub blob permalink & stack-trace & diff extraction, `SECURITY.md` out-of-scope parser, Markdown/CLI/JSON/SARIF reporters, composite GitHub Action.
- **v0.2.0 (Shipped to npm — 2026-12-31)** — C/C++ symbol adapter (`#7`), Maven/Gradle adapter with `<properties>` interpolation (`#8`), fabricated-body call verification, idempotent Action comment upserting, plugin contract tests, 16-case multi-language ablation benchmark (0/8 FP, 1/8 → 8/8 slop recall), npm OIDC publish workflow.
- **v0.2.1 (Shipped to npm — 2026-12-31)** — Normalized `package.json` `repository.url`, npm badge and `npx vulngate` Quick Start in `README.md`, and verified npm OIDC Trusted Publishing + Sigstore provenance (`logIndex=4672180304`).
- **v0.3.0 (Shipped to npm — 2027-01-01)** — PHP (`#15`), Composer (`#16`), Ruby (`#18`), and C# (`#19`) adapters (9 languages × 5 lockfile ecosystems), multi-segment dependency & `::` symbol extraction, 18-case ablation benchmark (`0/9` FP, `1/9 → 9/9` slop recall) (`#17`), and fixed npm OIDC workflow (`#13`, `#14`).
- **v0.4.0 (Prepared — 2027-01-01)** — Zero-dependency stdio MCP server (`vulngate mcp`, `#26`), Ruby `Gemfile.lock` adapter (`#25`, thanks `@alessiocapelli9-max`), and single-pass batch triage mode (`vulngate batch`, `#27`).
- **v0.5.0 (Target: Q1 2027)** — .NET NuGet lockfiles, Kotlin & Swift adapters, optional sandboxed PoC reproducer runner, Gitee / GitCode webhook adapters, `README_ZH.md`.

## Open `good first issue` Tasks

Browse the live backlog on [GitHub Issues](https://github.com/liuhaolin07/vulngate/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22):

1. `[Lockfile] Add .NET NuGet dependency adapter (.csproj / packages.lock.json)` (`#21`)
2. `[Language] Add Kotlin symbol adapter (.kt / .kts)` (`#22`)
3. `[Language] Add Swift symbol adapter (.swift)` (`#23`)
4. `[Benchmark] Expand multi-language benchmark with anonymized public CVE and AI-slop report pairs` (`#6`)
5. `[Docs] Add Chinese guide (README_ZH.md) and link from README.md` (`#11`)
