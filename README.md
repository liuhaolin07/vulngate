# VulnGate

**Deterministic fact-checking gate for incoming vulnerability reports — stop AI-generated slop before it wastes maintainer time, zero LLM required.**

[![CI](https://github.com/liuhaolin07/vulngate/actions/workflows/ci.yml/badge.svg)](https://github.com/liuhaolin07/vulngate/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/vulngate)](https://www.npmjs.com/package/vulngate)
[![Release](https://img.shields.io/github/v/release/liuhaolin07/vulngate)](https://github.com/liuhaolin07/vulngate/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node 20+](https://img.shields.io/badge/node-20%2B-339933.svg)](package.json)

English | [中文简介](#中文简介) | [Showcase](docs/SHOWCASE.md) | [Ecosystems & Benchmarks](docs/ecosystems-and-benchmarks.md) | [CI Cookbook](docs/ci-cookbook.md)

![VulnGate 30-Second Offline Demo](docs/assets/demo_terminal.gif)

## Quick Start (10 seconds)

```bash
# Zero-setup 30-second offline demo (3 sample reports: grounded / slop / insufficient evidence)
npx vulngate demo

# Fact-check a single report without installing
npx vulngate verify --repo /path/to/repo --report incoming_report.md

# Single-pass batch triage across an entire folder of reports
npx vulngate batch --repo . --reports-dir ./incoming_reports --format markdown --fail-on-ratio 0.5
```

## Example Objective Fact-Check Ledger

> **Summary:** 1 verified · 4 contradicted · 1 warnings · 0 unverified
> Multiple factual claims contradict the repository at HEAD. Please verify file paths, symbol names, and versions before deep triage.

| Status | Dimension | Claim | Objective Verification |
| :---: | --- | --- | --- |
| ✅ `verified` | `file_path` | `src/upload.ts` | File exists at HEAD: `src/upload.ts`. |
| ❌ `contradicted` | `file_path` | `src/legacy/unzip.ts` | File does not exist. Closest: `src/upload.ts`. |
| ❌ `contradicted` | `ast_symbol` | `extractArchiveUnsafe` | Symbol not found in AST index. Closest: `extractArchiveSafe`. |
| ❌ `contradicted` | `code_snippet` | `snippet#1 (src/upload.ts:12)` | Quoted code does not match HEAD (14% overlap). |
| ❌ `contradicted` | `dependency_version` | `tar@6.1.0` | Report claims `6.1.0`, repository has `7.4.3 (package-lock.json)`. |
| ⚠️ `warning` | `security_scope` | `tests/fixtures/vuln.ts` | Test/fixture path. |

VulnGate **never accuses reporters** — it emits strictly verifiable evidence (`insufficient_evidence` when no claims can be proven, `unverified` for semver-range-compatible manifests without lockfile pins).

## Real-World Proof

- **`0/23` valid false rejects & `23/23` slop recall** on the 46-case ablation benchmark (`6/6` policy & batch checks PASS).
- **`0` false contradictions** across **3 live `honojs/hono` advisories** + **8 real `OpenZeppelin`/`flask` GHSAs** (2,080 files indexed across 5 repos; `GHSA-699g` correctly flagged `v4.9.4` vs `HEAD v5.7.0`).
- **15 languages × 12 lockfile ecosystems**, with clause-level file ↔ symbol cross-checking and `semver`-backed range checks.

## Integrations

| Integration | Command / Snippet |
| --- | --- |
| **GitHub Action** (idempotent comments) | `uses: liuhaolin07/vulngate@v0.8.4` ([CI cookbook](docs/ci-cookbook.md)) |
| **MCP Server** (Claude / Cursor / Windsurf) | `npx -y vulngate mcp --allow-root /path/to/workspaces` |
| **Batch / SARIF** | `vulngate verify --format sarif --output vulngate.sarif` |

> **Full docs:** [Showcase & Adoption](docs/SHOWCASE.md) · [Ecosystems & Benchmarks](docs/ecosystems-and-benchmarks.md) · [CI Cookbook](docs/ci-cookbook.md) · [Roadmap](docs/roadmap.md)

## 中文简介

**VulnGate** 是面向开源维护者的**零大模型、纯确定性漏洞报告事实核验门禁**（CLI + GitHub Action + MCP）。覆盖 **15 种语言与 12 类锁文件生态**，围绕路径/历史、AST 符号与跨文件绑定、代码片段与捏造调用、`semver` 依赖范围、`SECURITY.md` 排除规则与可达性输出客观证据卡片——不指控报告人、不把“缺证据”当成“已证伪”。

安装：`npx vulngate verify --repo . --report report.md`；欢迎参与 [`good first issue`](https://github.com/liuhaolin07/vulngate/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)。

**License:** MIT — see [LICENSE](LICENSE) and [CHANGELOG.md](CHANGELOG.md).
