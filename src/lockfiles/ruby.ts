import type { LockfileAdapter, LockfileDependency } from "../types.js";

// Pinned gem entries inside `GEM` -> `specs:` are indented by exactly 4 spaces,
// e.g. `    rails (7.2.1)` or `    nokogiri (1.16.7-x86_64-linux)`.
// Sub-dependencies are indented by 6 spaces and carry range constraints.
const PINNED_GEM_RE = /^ {4}([A-Za-z0-9][A-Za-z0-9_.-]*)\s+\(([^)\s]+)\)\s*$/;

/**
 * Dependency adapter for Ruby Bundler lockfiles (`Gemfile.lock`).
 */
export class RubyLockfileAdapter implements LockfileAdapter {
  readonly name = "ruby";
  readonly filenames = ["Gemfile.lock"] as const;

  parse(content: string, relativePath: string): LockfileDependency[] {
    if (!content.trim()) return [];

    const out: LockfileDependency[] = [];
    const seen = new Set<string>();
    let inGemSection = false;
    let inSpecs = false;

    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trimEnd();
      if (!line) continue;

      if (!/^\s/.test(line)) {
        inGemSection = line === "GEM";
        inSpecs = false;
        continue;
      }

      if (!inGemSection) continue;

      if (/^ {2}specs:\s*$/.test(line)) {
        inSpecs = true;
        continue;
      }

      if (/^ {2}\S/.test(line)) {
        inSpecs = false;
        continue;
      }

      if (!inSpecs) continue;

      const match = PINNED_GEM_RE.exec(line);
      if (!match) continue;

      const name = match[1]!;
      const version = match[2]!;
      const key = `${name}@${version}`;
      if (seen.has(key)) continue;
      seen.add(key);

      out.push({
        name,
        version,
        sourceFile: relativePath,
        ecosystem: "other",
      });
    }

    return out;
  }
}
