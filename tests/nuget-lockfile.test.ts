import { describe, expect, it } from "vitest";
import { NugetLockfileAdapter } from "../src/lockfiles/nuget.js";

describe("NugetLockfileAdapter", () => {
  const adapter = new NugetLockfileAdapter();

  it("reads resolved versions per target framework from packages.lock.json and skips project references", () => {
    const lock = JSON.stringify({
      version: 1,
      dependencies: {
        "net8.0": {
          "Newtonsoft.Json": { type: "Direct", requested: "[13.0.3, )", resolved: "13.0.3", contentHash: "abc" },
          "Microsoft.Extensions.Logging": { type: "Transitive", resolved: "8.0.0", contentHash: "def" },
          "My.Shared": { type: "Project" },
        },
        "net6.0": {
          "Newtonsoft.Json": { type: "Direct", requested: "[13.0.3, )", resolved: "13.0.3", contentHash: "abc" },
          "Serilog": { type: "Direct", requested: "[3.1.1, )", resolved: "3.1.1", contentHash: "ghi" },
        },
      },
    });
    expect(adapter.parse(lock, "src/App/packages.lock.json")).toEqual([
      { name: "Newtonsoft.Json", version: "13.0.3", sourceFile: "src/App/packages.lock.json", ecosystem: "other" },
      { name: "Microsoft.Extensions.Logging", version: "8.0.0", sourceFile: "src/App/packages.lock.json", ecosystem: "other" },
      { name: "Serilog", version: "3.1.1", sourceFile: "src/App/packages.lock.json", ecosystem: "other" },
    ]);
  });

  it("reads PackageVersion entries from Directory.Packages.props, skipping comments, properties and floating versions", () => {
    const props = [
      "<Project>",
      "  <PropertyGroup><ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally></PropertyGroup>",
      "  <ItemGroup>",
      '    <PackageVersion Include="Newtonsoft.Json" Version="13.0.3" />',
      '    <PackageVersion Version="8.0.1" Include="Microsoft.Extensions.Hosting"/>',
      "    <!-- <PackageVersion Include=\"Commented.Out\" Version=\"1.0.0\" /> -->",
      '    <PackageVersion Include="FromProperty" Version="$(SerilogVersion)" />',
      '    <PackageVersion Include="Floating" Version="3.*" />',
      '    <PackageVersion Include="Ranged" Version="[2.1.0, 3.0.0)" />',
      '    <PackageVersion Include="Preview" Version="9.0.0-preview.1" />',
      "  </ItemGroup>",
      "</Project>",
    ].join("\n");
    expect(adapter.parse(props, "Directory.Packages.props")).toEqual([
      { name: "Newtonsoft.Json", version: "13.0.3", sourceFile: "Directory.Packages.props", ecosystem: "other" },
      { name: "Microsoft.Extensions.Hosting", version: "8.0.1", sourceFile: "Directory.Packages.props", ecosystem: "other" },
      { name: "Ranged", version: "2.1.0", sourceFile: "Directory.Packages.props", ecosystem: "other" },
      { name: "Preview", version: "9.0.0-preview.1", sourceFile: "Directory.Packages.props", ecosystem: "other" },
    ]);
  });

  it("returns an empty list for empty, malformed or unrelated input", () => {
    expect(adapter.parse("", "packages.lock.json")).toEqual([]);
    expect(adapter.parse("  \n", "Directory.Packages.props")).toEqual([]);
    expect(adapter.parse("{ not json", "packages.lock.json")).toEqual([]);
    expect(adapter.parse("[1, 2, 3]", "packages.lock.json")).toEqual([]);
    expect(adapter.parse('{"dependencies": {"net8.0": 5, "net6.0": {"A": null, "B": {"resolved": 3}}}}', "packages.lock.json")).toEqual([]);
    expect(adapter.parse("<Project><PackageVersion Include=", "Directory.Packages.props")).toEqual([]);
    expect(adapter.parse('{"dependencies": {}}', "other.json")).toEqual([]);
  });

  it("extracts and verifies PascalCase NuGet package@version claims end-to-end", async () => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const { verifyReport } = await import("../src/index.js");

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vg-nuget-e2e-"));
    try {
      fs.writeFileSync(
        path.join(dir, "packages.lock.json"),
        JSON.stringify({
          version: 1,
          dependencies: {
            "net8.0": { "Newtonsoft.Json": { type: "Direct", resolved: "13.0.3" } },
          },
        }),
      );
      fs.writeFileSync(
        path.join(dir, "Directory.Packages.props"),
        '<Project><ItemGroup><PackageVersion Include="Serilog" Version="3.1.1" /></ItemGroup></Project>',
      );
      const report = verifyReport({
        repoPath: dir,
        reportMarkdown: "Uses `Newtonsoft.Json@13.0.3`, stale `Newtonsoft.Json@12.0.1`, and `Serilog@3.0.0`.",
      });
      expect(report.results.some((r) => r.status === "verified" && r.claim === "Newtonsoft.Json@13.0.3")).toBe(true);
      expect(report.results.some((r) => r.status === "contradicted" && r.claim === "Newtonsoft.Json@12.0.1")).toBe(true);
      expect(report.results.some((r) => r.status === "contradicted" && r.claim === "Serilog@3.0.0")).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
