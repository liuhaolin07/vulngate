import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TOOL_VERSION } from "../src/engine.js";
import { extractClaimsFromMarkdown } from "../src/extractor/markdown-extractor.js";
import { createDefaultLanguageRegistry } from "../src/languages/registry.js";
import { createDefaultLockfileRegistry } from "../src/lockfiles/registry.js";

describe("Plugin registry contracts", () => {
  it("keeps TOOL_VERSION in sync with package.json", () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf-8")) as { version: string };
    expect(TOOL_VERSION).toBe(pkg.version);
  });

  it("extracts Terraform/Solidity/Scala prose-qualified symbols", () => {
    const extracted = extractClaimsFromMarkdown(
      "In `main.tf`, resource `aws_s3_phantom_backdoor_xyz` and module `vpc_missing` fail; contract `FakeVault` also fails.",
    );
    expect(extracted.symbols).toEqual(
      expect.arrayContaining(["aws_s3_phantom_backdoor_xyz", "vpc_missing", "FakeVault"]),
    );
  });
  it("registers language adapters with unique names, normalized non-overlapping extensions, and empty-input safety", () => {
    const adapters = createDefaultLanguageRegistry().list();
    expect(adapters.length).toBeGreaterThanOrEqual(6);

    const names = new Set<string>();
    const extOwner = new Map<string, string>();
    for (const adapter of adapters) {
      expect(names.has(adapter.name)).toBe(false);
      names.add(adapter.name);
      expect(adapter.extensions.length).toBeGreaterThan(0);

      for (const ext of adapter.extensions) {
        expect(ext.startsWith(".")).toBe(true);
        expect(ext).toBe(ext.toLowerCase());
        expect(extOwner.has(ext)).toBe(false);
        extOwner.set(ext, adapter.name);
      }

      // Empty file safety and determinism
      expect(adapter.extractSymbols("", `empty${adapter.extensions[0]!}`)).toEqual([]);
    }
  });

  it("registers lockfile adapters with unique names, non-overlapping filenames, and empty-input safety", () => {
    const adapters = createDefaultLockfileRegistry().list();
    expect(adapters.length).toBeGreaterThanOrEqual(4);

    const names = new Set<string>();
    const fileOwner = new Map<string, string>();
    for (const adapter of adapters) {
      expect(names.has(adapter.name)).toBe(false);
      names.add(adapter.name);
      expect(adapter.filenames.length).toBeGreaterThan(0);

      for (const fname of adapter.filenames) {
        const key = fname.toLowerCase();
        expect(fileOwner.has(key)).toBe(false);
        fileOwner.set(key, adapter.name);
      }

      expect(adapter.parse("", adapter.filenames[0]!)).toEqual([]);
    }
  });
});
