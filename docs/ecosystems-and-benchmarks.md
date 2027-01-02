# VulnGate Supported Ecosystems, Benchmarks & Integrations

This document collects the full 15-language × 12-lockfile coverage matrix, reproducible ablation benchmarks, and integration details moved out of the streamlined landing `README.md`.

## 6-Dimension Verification Matrix

1. **File Paths & Git History** — Verifies referenced paths (including GitHub/GitLab/Gitee `blob` permalinks and JS/Python stack traces), suffix matches, historical deletions via `git log`, and closest existing files.
2. **15 Language Adapters** — TypeScript/JavaScript (official TypeScript Compiler API), Python, Go, Rust, Java, C/C++, PHP, Ruby, C#, Kotlin, Shell/Bash, Swift, Terraform/HCL (`.tf`), Solidity (`.sol`), and Scala (`.scala`/`.sc`), plus clause-level file ↔ symbol cross-checking (`file_symbol_mismatch`).
3. **Code Snippet Similarity & Fabricated-Call Detection** — Identifier-weighted sliding-window overlap (including `diff` blocks) plus detection of fabricated body calls (`strcpy()`, `system()`, etc.).
4. **12 Lockfile & Manifest Ecosystems** — `package.json` (preserving semver ranges verified via `semver`), `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock` (Classic v1 & Berry v2–v4), `pyproject.toml`, `requirements.txt`, `uv.lock`, `poetry.lock`, `Cargo.toml`, `Cargo.lock`, `go.mod`, `pom.xml` (`<properties>` interpolation), `build.gradle`, `build.gradle.kts`, `composer.json`, `composer.lock`, `Gemfile.lock`, `pubspec.yaml`, `pubspec.lock`, `mix.exs`, `mix.lock`, `deno.json(c)`, `deno.lock`, `packages.lock.json`, `Directory.Packages.props`, `vcpkg.json`, `conanfile.txt`, and `CMakeLists.txt`.
5. **`SECURITY.md` & Test Scope** — Parses out-of-scope rules and flags test/fixture/example/doc paths.
6. **Non-Test Call-Site Reachability** — Flags symbols defined only in tests or lacking external non-test references.

## Empirical Evaluation (`npm run bench`)

| Suite | Scope | Valid False-Reject Rate | Naive Path-Only Recall | VulnGate Full Recall | Notes |
| --- | --- | ---: | ---: | ---: | --- |
| **46-case progressive & LOO ablation** | 12 languages & 12 lockfile ecosystems | **0/23 (0.0%)** | 1/23 (4.3%) | **23/23 (100.0%)** | Positive LOO delta on every factor; **6/6** policy & batch checks PASS |
| **Live `honojs/hono` Security Advisories** (`GHSA-fp85-3h2p-83r3`, `GHSA-mw99-gmf7-9h45`, `GHSA-4g8q-x826-x59j`) | Real `honojs/hono` checkout | **0 false contradictions** | — | N/A | Accurately verifies `validator`, `streamSSE`, `stream`, `stream.onAbort` |
| **Real `OpenZeppelin` & `flask` GHSAs** (8 advisories, `v0.8.0` stress test) | 2,080 files across 5 repos (`terraform-aws-s3-bucket`, `openzeppelin-contracts`, `requests-scala`, `zio-json`, `flask`) | **0 false contradictions** | — | N/A | 2 `contradicted` on `GHSA-699g` are true `v4.9.4` vs `HEAD v5.7.0` delta |
| **Large-repo indexing** (`antgroup/YASA-Engine`) | 1,225 files · 6,071 symbols · 1,064 deps | 0 false rejects | — | Verified | ~7.1s cold index locally |

## Integrations

- **CLI**: `npx vulngate verify --repo . --report report.md` (supports `--format markdown|sarif|json`, `--policy .vulngate.json`, `--fail-on-contradictions`).
- **Single-Pass Batch Triage**: `vulngate batch --repo . --reports-dir ./incoming_reports --format markdown --fail-on-ratio 0.5`.
- **MCP Server**: `npx -y vulngate mcp --allow-root /path/to/workspaces` (exposes `vulngate_verify_report`, `vulngate_verify_file`, and `vulngate_batch_triage`).
- **GitHub Action**: `uses: liuhaolin07/vulngate@v0.8.3` with `comment-on-issue: "true"` (idempotent updates; see [ci-cookbook.md](ci-cookbook.md)).
