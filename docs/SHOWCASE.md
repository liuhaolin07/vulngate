# VulnGate Showcase & Real-World Adoption

This page tracks **verified third-party adoption, independent evaluations, and real false-positive fixes** for VulnGate.

> **No placeholder entries.** We only list real repositories, advisories, or maintainer-reported cases with verifiable public links.

## Adopters & Integrations

*Target milestone: 3+ independent third-party projects using VulnGate in security-report triage, GitHub Actions, or MCP workflows.*

| Project / Organization | Integration | Link / Notes |
| --- | --- | --- |
| *Open slot — submit yours!* | CLI / GitHub Action / Batch / MCP | [Open an issue](https://github.com/liuhaolin07/vulngate/issues/new) to be featured |

## Verified Evaluations & Real-World Fixes

- **46-case ablation benchmark**: `0/23` valid false rejects and `23/23` AI-slop recall (`6/6` policy & batch checks passing).
- **Live public advisories**: `0` false contradictions across **3 live `honojs/hono` advisories** and **8 real `OpenZeppelin`/`flask` GHSAs** (2,080 files indexed across 5 repos).
- **Round-2 & Round-3 audit tracking**: multi-file swapped definitions & `semver` range checks fixed in `v0.8.3`; remaining natural-language claim-linking cases tracked in [Issue #89](https://github.com/liuhaolin07/vulngate/issues/89).
