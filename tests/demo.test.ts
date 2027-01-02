import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { renderDemoOutput, runDemo } from "../src/demo.js";

const tmpDirs: string[] = [];

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("vulngate demo", () => {
  it("generates 3 offline sample reports covering grounded, contradicted, and insufficient evidence verdicts", () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "vg-demo-test-"));
    tmpDirs.push(out);

    const res = runDemo(out);
    expect(res.reports).toHaveLength(3);
    expect(fs.existsSync(path.join(res.repoDir, "src/auth.ts"))).toBe(true);
    expect(fs.existsSync(path.join(res.reportsDir, "01_grounded_report.md"))).toBe(true);

    const byName = new Map(res.reports.map((r) => [r.reportSource, r]));
    const grounded = byName.get("01_grounded_report.md")!;
    const slop = byName.get("02_hallucinated_slop.md")!;
    const insuff = byName.get("03_insufficient_evidence.md")!;

    expect(grounded.summary.triageHint).toBe("looks_grounded");
    expect(grounded.summary.contradicted).toBe(0);
    expect(grounded.summary.verified).toBeGreaterThanOrEqual(2);

    expect(slop.summary.contradicted).toBeGreaterThanOrEqual(3);
    expect(slop.summary.triageHint).toBe("high_contradiction_rate");

    expect(insuff.summary.contradicted).toBe(0);
    expect(insuff.summary.verified).toBe(0);
    expect(insuff.summary.unverified).toBeGreaterThanOrEqual(1);
    expect(insuff.summary.triageHint).toBe("insufficient_evidence");

    const rendered = renderDemoOutput(res);
    expect(rendered).toContain("Offline 30-Second Demo");
    expect(rendered).toContain("01_grounded_report.md");
    expect(rendered).toContain("02_hallucinated_slop.md");
    expect(rendered).toContain("03_insufficient_evidence.md");
  });
});
