import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TerraformLockfileAdapter, verifyReport } from "../src/index.js";

const SAMPLE_LOCKFILE = `# This file is maintained automatically by "terraform init".
# Manual edits may be lost in future updates.

provider "registry.terraform.io/hashicorp/aws" {
  version     = "5.40.0"
  constraints = "~> 5.0"
  hashes = [
    "h1:abc123",
    "zh:def456",
  ]
}

// Commented-out provider should be ignored
// provider "registry.terraform.io/hashicorp/random" {
//   version = "3.6.0"
// }

/* Block-commented provider should also be ignored
provider "registry.terraform.io/hashicorp/null" {
  version = "3.2.2"
}
*/

provider "registry.terraform.io/hashicorp/google" {
  version     = "5.22.0"
  constraints = ">= 5.0.0"
}
`;

describe("TerraformLockfileAdapter", () => {
  const adapter = new TerraformLockfileAdapter();

  it("parses provider blocks and exposes both full registry paths and short namespace/type names", () => {
    const deps = adapter.parse(SAMPLE_LOCKFILE, ".terraform.lock.hcl");
    expect(deps).toEqual([
      {
        name: "registry.terraform.io/hashicorp/aws",
        version: "5.40.0",
        sourceFile: ".terraform.lock.hcl",
        ecosystem: "other",
      },
      {
        name: "hashicorp/aws",
        version: "5.40.0",
        sourceFile: ".terraform.lock.hcl",
        ecosystem: "other",
      },
      {
        name: "registry.terraform.io/hashicorp/google",
        version: "5.22.0",
        sourceFile: ".terraform.lock.hcl",
        ecosystem: "other",
      },
      {
        name: "hashicorp/google",
        version: "5.22.0",
        sourceFile: ".terraform.lock.hcl",
        ecosystem: "other",
      },
    ]);
  });

  it("returns an empty list for empty or comment-only input", () => {
    expect(adapter.parse("", ".terraform.lock.hcl")).toEqual([]);
    expect(adapter.parse("# only comments\n/* block */\n", ".terraform.lock.hcl")).toEqual([]);
  });

  it("verifies full and short provider names and flags version mismatches end to end", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-tf-lock-"));
    try {
      fs.writeFileSync(path.join(tmpDir, ".terraform.lock.hcl"), SAMPLE_LOCKFILE, "utf-8");

      const matchingReport = `
## Dependency Report
- Affected provider: \`registry.terraform.io/hashicorp/aws@5.40.0\`
- Secondary provider: \`hashicorp/google@5.22.0\`
`;
      const ok = verifyReport({
        repoPath: tmpDir,
        reportMarkdown: matchingReport,
        reportSource: "tf-ok.md",
      });
      const depResults = ok.results.filter((r) => r.dimension === "dependency_version");
      expect(depResults).toHaveLength(2);
      expect(depResults.every((r) => r.status === "verified")).toBe(true);

      const mismatchReport = `
## Dependency Report
- Affected provider: \`hashicorp/aws@4.67.0\`
`;
      const bad = verifyReport({
        repoPath: tmpDir,
        reportMarkdown: mismatchReport,
        reportSource: "tf-bad.md",
      });
      const badDep = bad.results.find((r) => r.dimension === "dependency_version");
      expect(badDep?.status).toBe("contradicted");
      expect(badDep?.message).toContain("5.40.0");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
