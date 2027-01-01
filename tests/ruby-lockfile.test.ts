import { describe, expect, it } from "vitest";
import { createDefaultLockfileRegistry } from "../src/lockfiles/registry.js";
import { RubyLockfileAdapter } from "../src/lockfiles/ruby.js";

const SAMPLE_GEMFILE_LOCK = `GEM
  remote: https://rubygems.org/
  specs:
    actionpack (7.2.1)
      actionview (= 7.2.1)
      rack (>= 2.2.4, < 4)
    nokogiri (1.16.7-x86_64-linux)
      racc (~> 1.4)
    rack (3.1.7)
    rails (7.2.1)
      actionpack (= 7.2.1)
      activesupport (= 7.2.1)

GIT
  remote: https://github.com/example/private-gem.git
  revision: 0123456789abcdef
  specs:
    private-gem (0.5.0)
      rack (>= 2.0)

PLATFORMS
  x86_64-linux

DEPENDENCIES
  nokogiri (~> 1.16)
  rails (~> 7.2)

BUNDLED WITH
   2.5.18
`;

describe("RubyLockfileAdapter", () => {
  const adapter = new RubyLockfileAdapter();

  it("is registered for Gemfile.lock in the default registry", () => {
    const registry = createDefaultLockfileRegistry();
    expect(registry.resolve("Gemfile.lock")?.name).toBe("ruby");
    expect(registry.resolve("services/api/Gemfile.lock")?.name).toBe("ruby");
  });

  it("returns an empty list for empty or whitespace-only input", () => {
    expect(adapter.parse("", "Gemfile.lock")).toEqual([]);
    expect(adapter.parse("   \n\t\n", "Gemfile.lock")).toEqual([]);
  });

  it("parses pinned GEM specs and ignores sub-dependencies and other sections", () => {
    const deps = adapter.parse(SAMPLE_GEMFILE_LOCK, "backend/Gemfile.lock");

    expect(deps).toEqual([
      {
        name: "actionpack",
        version: "7.2.1",
        sourceFile: "backend/Gemfile.lock",
        ecosystem: "other",
      },
      {
        name: "nokogiri",
        version: "1.16.7-x86_64-linux",
        sourceFile: "backend/Gemfile.lock",
        ecosystem: "other",
      },
      {
        name: "rack",
        version: "3.1.7",
        sourceFile: "backend/Gemfile.lock",
        ecosystem: "other",
      },
      {
        name: "rails",
        version: "7.2.1",
        sourceFile: "backend/Gemfile.lock",
        ecosystem: "other",
      },
    ]);
  });

  it("handles multiple GEM blocks and deduplicates identical pinned entries", () => {
    const lock = `GEM
  remote: https://rubygems.org/
  specs:
    rake (13.2.1)
    rack (3.1.7)

GEM
  remote: https://gems.example.com/
  specs:
    rack (3.1.7)
    sidekiq (7.3.1)
      redis-client (>= 0.22.0)
`;
    const deps = adapter.parse(lock, "Gemfile.lock");
    expect(deps.map((d) => `${d.name}@${d.version}`)).toEqual([
      "rake@13.2.1",
      "rack@3.1.7",
      "sidekiq@7.3.1",
    ]);
  });

  it("handles CRLF line endings cleanly", () => {
    const crlf = "GEM\r\n  remote: https://rubygems.org/\r\n  specs:\r\n    puma (6.4.3)\r\n      nio4r (~> 2.0)\r\n";
    expect(adapter.parse(crlf, "Gemfile.lock")).toEqual([
      {
        name: "puma",
        version: "6.4.3",
        sourceFile: "Gemfile.lock",
        ecosystem: "other",
      },
    ]);
  });
});
