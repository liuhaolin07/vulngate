# VulnGate Roadmap & `good first issue` Backlog

VulnGate is structured around clean plugin interfaces (`LanguageAdapter`, `LockfileAdapter`, and benchmark fixtures) so community contributors can expand language and ecosystem coverage independently.

## Upcoming Milestones

- **v0.1.0 (Shipped — 2026-12-30)** — 6-dimension deterministic fact-checking engine, JS/TS + Python + Go + Rust + Java AST adapters, npm/pnpm/Python/Cargo/go.mod lockfile verifiers, GitHub blob permalink & stack-trace & diff extraction, `SECURITY.md` out-of-scope parser, Markdown/CLI/JSON/SARIF reporters, composite GitHub Action.
- **v0.2.0 (Shipped to npm — 2026-12-31)** — C/C++ symbol adapter (`#7`), Maven/Gradle adapter with `<properties>` interpolation (`#8`), fabricated-body call verification, idempotent Action comment upserting, plugin contract tests, 16-case multi-language ablation benchmark (0/8 FP, 1/8 → 8/8 slop recall), npm OIDC publish workflow.
- **v0.2.1 (Prepared — 2026-12-31)** — Normalized `package.json` `repository.url`, npm badge and `npx vulngate` Quick Start in `README.md`, and OIDC Trusted Publishing provenance verification release.
- **v0.3.0 (Target: Jan–Feb 2027)** — PHP / Ruby / C# language adapters, Composer / NuGet lockfile adapters, optional sandboxed PoC reproducer runner, Gitee / GitCode webhook adapters, `README_ZH.md`.

## Open `good first issue` Tasks

Browse the live backlog on [GitHub Issues](https://github.com/liuhaolin07/vulngate/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22):

1. `[Language] Add PHP symbol adapter (.php)` (`#2`)
2. `[Language] Add Ruby symbol adapter (.rb)` (`#3`)
3. `[Lockfile] Add PHP composer.json & composer.lock dependency adapter` (`#5`)
4. `[Benchmark] Expand multi-language benchmark with anonymized public CVE and AI-slop report pairs` (`#6`)
5. `[Language] Add C# symbol adapter (.cs)` / `[Lockfile] Add NuGet (.csproj / packages.lock.json)` / `[Docs] Add README_ZH.md`
