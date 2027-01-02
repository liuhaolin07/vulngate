# VulnGate

**Deterministic fact-checking gate for incoming vulnerability reports and security advisories — stop AI slop before it wastes maintainer time, zero LLM required.**

[![CI](https://github.com/liuhaolin07/vulngate/actions/workflows/ci.yml/badge.svg)](https://github.com/liuhaolin07/vulngate/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/vulngate)](https://www.npmjs.com/package/vulngate)
[![Release](https://img.shields.io/github/v/release/liuhaolin07/vulngate)](https://github.com/liuhaolin07/vulngate/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node 20+](https://img.shields.io/badge/node-20%2B-339933.svg)](package.json)

English | [中文简介](#中文简介)

---

## Why VulnGate?

Open-source maintainers are flooded with plausible-looking, LLM-generated ("AI slop") vulnerability reports citing hallucinated functions, mismatched line numbers, outdated dependencies, or test-only fixtures. Maintainers cannot blindly reject reports for fear of missing a real 0-day — yet manual triage takes hours.

**VulnGate** runs **100% locally with zero LLM calls and zero API keys**. Given a repository and an incoming Markdown vulnerability report (GitHub Issue, Security Advisory, or `.md` file), it produces an objective **6-Dimension Fact-Check Ledger** in seconds:

1. **File Paths & Git History** — Verifies every referenced path (including GitHub/GitLab/Gitee `blob` permalinks and JS/Python stack traces) at `HEAD`, checks suffix matches, flags deleted historical paths via `git log`, and suggests closest existing files.
2. **Multi-Language AST Symbols** — Indexes real functions, classes, and methods across **15 languages** (official TypeScript Compiler API for JS/TS/JSX/TSX + Python + Go + Rust + Java + C/C++ + PHP + Ruby + C# + Kotlin + Shell/Bash + Swift + Terraform/HCL + Solidity + Scala) to catch hallucinated APIs while ignoring language builtins and stdlib methods.
3. **Code Snippet Similarity & Fabricated-Call Detection** — Sliding-window identifier-weighted token overlap between quoted report snippets (including `diff` blocks) and actual `HEAD` code, plus cross-language detection of fabricated body calls (e.g., borrowing a real function signature while inventing `strcpy()`/`system()`).
4. **Lockfile & Dependency Versions** — Verifies `pkg@version` claims (including scoped npm `@scope/pkg`, Composer `vendor/pkg`, and Go `host/org/repo`) against `package.json`, `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock` (Classic v1 & Berry v2–v4), `pyproject.toml`, `requirements.txt`, `uv.lock`, `poetry.lock`, `Cargo.toml`, `Cargo.lock`, `go.mod`, `pom.xml` (with `<properties>` interpolation), `build.gradle`, `build.gradle.kts`, `composer.json`, `composer.lock`, `Gemfile.lock`, `pubspec.yaml`, `pubspec.lock`, `mix.exs`, `mix.lock`, `deno.json`, `deno.jsonc`, `deno.lock`, `packages.lock.json`, `Directory.Packages.props`, `vcpkg.json`, `conanfile.txt`, and `CMakeLists.txt`.
5. **SECURITY.md & Test Scope** — Parses out-of-scope rules from `SECURITY.md` and flags test/fixture/example/doc paths.
6. **Non-Test Call-Site Reachability Hint** — Flags symbols defined only in test fixtures or with zero non-test references.

VulnGate **never accuses reporters** — it surfaces strictly verifiable facts so maintainers decide in 5 seconds.

---

## Example Output (GitHub Issue / Advisory Card)

```markdown
### 🛡️ VulnGate Objective Fact-Check Ledger

> **Summary:** 1 verified · 4 contradicted · 1 warnings · 0 unverified
> Multiple factual claims contradict the repository at HEAD. Please verify file paths, symbol names, and versions before deep triage.

| Status | Dimension | Claim | Objective Verification |
| :---: | --- | --- | --- |
| ✅ `verified` | `file_path` | `src/upload.ts` | File exists at HEAD: `src/upload.ts`. |
| ❌ `contradicted` | `file_path` | `src/legacy/unzip.ts` | File `src/legacy/unzip.ts` does not exist in the repository. Closest files: `src/upload.ts`. |
| ❌ `contradicted` | `ast_symbol` | `extractArchiveUnsafe` | Symbol `extractArchiveUnsafe` was not found in the repository AST index. Closest symbols: `extractArchiveSafe`. |
| ❌ `contradicted` | `code_snippet` | `snippet#1 (src/upload.ts:12)` | Quoted code does not match `src/upload.ts` at HEAD (max token overlap: 14%). |
| ❌ `contradicted` | `dependency_version` | `tar@6.1.0` | Version mismatch for `tar`: report claims `6.1.0`, repository has `7.4.3 (package-lock.json)`. |
| ⚠️ `warning` | `security_scope` | `tests/fixtures/vuln.ts` | Path `tests/fixtures/vuln.ts` appears to be a test, fixture, example, or documentation file. |
```

---

## Quick Start

### CLI (via npm)

```bash
# Run without installing
npx vulngate verify --repo /path/to/repo --report incoming_report.md

# Or install globally
npm install -g vulngate
vulngate verify --repo . --report report.md --format markdown
vulngate verify --repo . --report report.md --format sarif --output vulngate.sarif --fail-on-contradictions

# Single-pass batch triage across an entire directory of reports (indexes repo once)
vulngate batch --repo . --reports-dir ./incoming_reports --format markdown --fail-on-ratio 0.5
```

### MCP Server (Claude Desktop / Cursor / Windsurf)

VulnGate ships a zero-dependency stdio **Model Context Protocol (MCP)** server exposing `vulngate_verify_report`, `vulngate_verify_file`, and `vulngate_batch_triage`. Add it directly to your MCP client config (optionally pass `--allow-root` to sandbox reads):

```json
{
  "mcpServers": {
    "vulngate": {
      "command": "npx",
      "args": ["-y", "vulngate", "mcp", "--allow-root", "/path/to/workspaces"]
    }
  }
}
```

### From source

```bash
git clone https://github.com/liuhaolin07/vulngate.git
cd vulngate
npm install && npm run build
node dist/cli.js verify --repo /path/to/repo --report incoming_report.md
```

### GitHub Action (`action.yml`)

```yaml
name: VulnGate Security Report Fact-Check
on:
  issues:
    types: [opened, labeled]

jobs:
  fact-check:
    if: contains(github.event.issue.labels.*.name, 'security')
    runs-on: ubuntu-latest
    permissions:
      contents: read
      issues: write
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: liuhaolin07/vulngate@v0.8.2
        with:
          comment-on-issue: "true"
```

Re-running on issue edits or re-labels updates the existing `<!-- vulngate-fact-check -->` comment in place instead of posting duplicates.

For copy-paste recipes — a GitHub Issue Form paired with this Action,
`.vulngate.json` policy examples, and a scheduled batch-triage workflow —
see the [CI cookbook](docs/ci-cookbook.md).

---

## Empirical Evaluation (Reproducible Ablation Benchmark)

Run `npm run bench` to reproduce the **46-case** multi-language progressive & leave-one-out ablation benchmark across **all 12 supported languages & 12 lockfile ecosystems** (see [`benchmark/README.md`](benchmark/README.md)):

| Suite | Scope | Valid False-Reject Rate | Naive Path-Only Recall | VulnGate Full Recall | Notes |
| --- | --- | ---: | ---: | ---: | --- |
| **46-case progressive & LOO ablation (`npm run bench`)** | TS/JS, Python, Go, Rust, Java, C/C++, PHP, Ruby, C#, Kotlin, Shell/Bash, Swift + npm/Yarn/PyPI/Cargo/go.mod/Maven/Composer/Gemfile.lock/Dart/Elixir/Deno/NuGet/CMake+vcpkg+Conan | **0/23 (0.0%)** | 1/23 (4.3%) | **23/23 (100.0%)** | Every factor carries positive LOO marginal value (`-path`: 1, `-line_bounds`: 1, `-ast_symbol`: 6, `-snippet_overlap`: 1, `-fabricated_calls`: 2, `-dependency`: 11); **6/6** policy & batch digest checks PASS |
| Real published `honojs/hono` Security Advisories (`GHSA-fp85-3h2p-83r3`, `GHSA-mw99-gmf7-9h45`, `GHSA-4g8q-x826-x59j`) | Live `honojs/hono` checkout | **0 false contradictions** | — | N/A | Accurately verifies `validator`, `streamSSE`, `stream`, `stream.onAbort` with 0 English-prose symbol noise |
| Real large repository indexing (`antgroup/YASA-Engine`) | 1,225 files · 6,071 AST symbols · 1,064 deps | 0 false rejects | — | Verified | Full cold AST + lockfile index completes in ~7.1s locally |

## Contributing (Plug-and-Play Architecture)

VulnGate is structured into clean plugin slots (`src/languages/`, `src/lockfiles/`, `benchmark/`) so contributors can add a new language adapter (`kotlin.ts`), lockfile adapter (`nuget.ts`), or anonymized benchmark report in under 30 minutes. See [CONTRIBUTING.md](CONTRIBUTING.md) and our open [`good first issue`](https://github.com/liuhaolin07/vulngate/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) tasks!

---

## 中文简介

**VulnGate** 是一款面向开源项目维护者与安全响应团队的**零大模型、纯确定性漏洞报告事实核验门禁（CLI + 原生 GitHub Action）**，用于快速识别 AI 幻觉编造的虚假漏洞报告（AI Slop），同时坚持「只摆客观事实、不误杀真白帽」原则。

核心 6 维事实核验：
1. **文件路径与 Git 历史核验**（含最近似路径与历史已删文件提示）
2. **15 语言 AST 符号核验**（JS/TS 官方 TypeScript Compiler API + Python + Go + Rust + Java + C/C++ + PHP + Ruby + C# + Kotlin + Shell/Bash + Swift + Terraform/HCL + Solidity + Scala）
3. **语义加权代码片段与捏造调用核验**（拦截“借用真实函数签名、编造 `strcpy()`/`system()` 等不存在调用”的 AI 幻觉）
4. **锁文件依赖版本核验**（npm / pnpm / **Yarn Classic v1 & Berry** / Python `requirements.txt` / `pyproject.toml` / `uv.lock` / `poetry.lock` / Cargo / `go.mod` / Maven `pom.xml` / Gradle / Composer `composer.json` & `composer.lock` / Ruby **`Gemfile.lock`** / Dart **`pubspec.yaml` & `pubspec.lock`** / Elixir **`mix.exs` & `mix.lock`** / Deno **`deno.json(c)` & `deno.lock`** / .NET NuGet **`packages.lock.json` & `Directory.Packages.props`** / C/C++ **`vcpkg.json`, `conanfile.txt` & `CMakeLists.txt`**）
5. **`SECURITY.md` 排除范围与测试夹具路径核验**
6. **非测试源码引用可达性提示**

安装使用：可直接 `npx vulngate verify --repo . --report report.md`、**单次索引批量分诊** `vulngate batch --repo . --reports-dir ./issues`，或以零依赖 stdio **MCP Server**（`npx -y vulngate mcp --allow-root /path/to/workspaces`，含 `vulngate_batch_triage`）接入 Claude Desktop / Cursor / Windsurf；GitHub Action（`liuhaolin07/vulngate@v0.8.0`）已支持幂等更新同一条核验评论（不刷屏）。欢迎通过 PR 扩展新语言 / 锁文件适配器、`README_ZH.md` 与基准集，详见 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [`good first issue`](https://github.com/liuhaolin07/vulngate/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)。

## License

MIT — see [LICENSE](LICENSE) and [CHANGELOG.md](CHANGELOG.md).
