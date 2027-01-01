# VulnGate CI Cookbook

Copy-paste recipes for wiring VulnGate into GitHub. All snippets below use
the published Action `liuhaolin07/vulngate@v0.6.0` and the `vulngate` CLI
from npm. VulnGate only reports objective facts; it never accuses a
reporter, and a human maintainer still makes the final triage decision.

## 1. GitHub Issue Form + VulnGate Action

An Issue Form makes reporters supply the exact file paths, symbols, and
versions VulnGate can fact-check, instead of free-form prose. Add this as
`.github/ISSUE_TEMPLATE/security-report.yml` in your repository:

```yaml
name: Security report
description: Report a possible vulnerability with checkable facts
title: "[Security] "
labels: ["security"]
body:
  - type: markdown
    attributes:
      value: |
        Thanks for reporting. Please name exact file paths, function or
        class names, and dependency versions so each claim can be
        verified against the code. Do not include secrets, tokens, or
        private data. If this repository's SECURITY.md asks for private
        disclosure of sensitive issues, follow it instead of this form.
  - type: textarea
    id: summary
    attributes:
      label: Summary
      description: What is the vulnerability, in a few sentences?
    validations:
      required: true
  - type: textarea
    id: affected-code
    attributes:
      label: Affected files and symbols
      description: >-
        One claim per line: exact repository paths (for example
        `src/upload.ts`) and the function or class names involved.
      placeholder: |
        src/upload.ts
        extractArchiveSafe
    validations:
      required: true
  - type: input
    id: affected-version
    attributes:
      label: Affected version or dependency
      description: >-
        The release, commit, or dependency version you tested, for
        example `tar@7.4.3`.
    validations:
      required: true
  - type: textarea
    id: proof-of-concept
    attributes:
      label: Proof of concept
      description: >-
        Minimal steps or code that demonstrate the issue. Quote code
        exactly as it appears in the repository where you can.
    validations:
      required: true
  - type: textarea
    id: impact
    attributes:
      label: Impact
      description: What can an attacker do if this is real?
    validations:
      required: false
```

The form applies the `security` label, which the workflow below uses as
its trigger gate. Add `.github/workflows/vulngate.yml`:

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
      - uses: liuhaolin07/vulngate@v0.6.0
        with:
          comment-on-issue: "true"
```

Notes:

- With no `report-path` input, the Action verifies the triggering issue
  body, so the form answers above are what gets checked.
- `comment-on-issue: "true"` posts the fact-check ledger as an issue
  comment; re-running on edits or re-labels updates that same comment in
  place instead of posting duplicates. It needs the `issues: write`
  permission shown above.
- `fetch-depth: 0` gives VulnGate the Git history it uses to flag paths
  that were deleted in earlier commits.
- Set `fail-on-contradictions: "true"` only if you want the workflow run
  itself to fail when contradicted claims are found; the default
  (`"false"`) just reports.

## 2. Policy file: `.vulngate.json`

The CLI auto-discovers `.vulngate.json` at the repository root (or pass
`--policy <file>` to `vulngate verify` / `vulngate batch`). Note the
GitHub Action does not take a policy input, so this file affects CLI and
batch runs, not the Action comment above.

```json
{
  "failOnRatio": 0.5,
  "ignorePaths": ["vendor/**", "generated/*.ts"],
  "ignoreSymbols": ["legacyHelper"],
  "ignoreDependencies": ["left-pad"],
  "extraOutOfScope": ["examples/**", "benchmark/**"]
}
```

- `failOnRatio` — for `vulngate batch`, exit with code 1 when any
  report's contradiction ratio (contradicted / (verified + contradicted))
  meets or exceeds this threshold, unless `--fail-on-ratio` overrides it.
- `ignorePaths` — glob patterns (`*` matches within one path segment,
  `**` across segments). File-path and security-scope claims matching a
  pattern are dropped from the report.
- `ignoreSymbols` — symbol names (case-insensitive) whose AST-symbol
  claims are dropped, for example names provided by a framework.
- `ignoreDependencies` — dependency names (case-insensitive, without the
  version) whose version claims are dropped.
- `extraOutOfScope` — glob patterns for paths your project treats as out
  of scope; claimed paths matching them get a `security_scope` warning.

Start from an empty policy (`{}`) and add entries only for claims your
team has confirmed are noise; every entry hides a class of finding.

## 3. Batch triage on a schedule (cron)

For maintainer teams that collect reports as Markdown files (for example
exported issues in an `incoming_reports/` folder), `vulngate batch`
indexes the repository once and checks every report in the directory.
This workflow runs it weekly and uploads the Markdown summary as an
artifact. It does not fetch issues by itself — your export step must put
the report files in `incoming_reports/` first.

```yaml
name: VulnGate Batch Triage
on:
  schedule:
    - cron: "0 6 * * 1"
  workflow_dispatch:

jobs:
  batch-triage:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
      - name: Run VulnGate batch triage
        run: >-
          npx -y vulngate batch --repo . --reports-dir ./incoming_reports
          --format markdown --output batch-triage.md --fail-on-ratio 0.5
      - name: Upload triage summary
        if: ${{ !cancelled() && hashFiles('batch-triage.md') != '' }}
        uses: actions/upload-artifact@v4
        with:
          name: vulngate-batch-triage
          path: batch-triage.md
```

- `--fail-on-ratio 0.5` makes the run fail when any single report is at
  least half contradicted, so a red run means "look at the artifact".
  Drop the flag (and rely on `failOnRatio` in `.vulngate.json`, or
  neither) if you only want the report.
- Use `--format sarif --output vulngate.sarif` instead of Markdown if
  you want to feed results into a SARIF viewer, or
  `--fail-on-contradictions` to fail on any contradicted claim at all.
- Cron times are UTC; adjust `0 6 * * 1` (Mondays 06:00 UTC) to your
  team's triage cadence, and keep `workflow_dispatch` for manual runs.
