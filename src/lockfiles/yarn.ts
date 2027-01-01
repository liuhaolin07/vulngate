import type { LockfileAdapter, LockfileDependency } from "../types.js";

const NON_REGISTRY_SPEC_RE = /^(?:workspace:|link:|file:|portal:|patch:|git\+|https?:)/i;

/**
 * Extracts package name from a Yarn v1 or Berry descriptor key:
 * - `"lodash@^4.17.21"` -> `lodash`
 * - `"@scope/pkg@npm:^1.2.3"` -> `@scope/pkg`
 * - `lodash@^4.17.21` -> `lodash`
 */
function parseDescriptorName(rawSpec: string): string | null {
  const cleaned = rawSpec.trim().replace(/^['"]|['"]$/g, "");
  if (!cleaned || cleaned.startsWith("__") || cleaned.startsWith("#")) return null;
  // Find `@` separating name from version range (index > 0 to allow scoped `@org/pkg`).
  const atIdx = cleaned.indexOf("@", cleaned.startsWith("@") ? 1 : 0);
  if (atIdx <= 0) return null;
  const name = cleaned.slice(0, atIdx).trim();
  const range = cleaned.slice(atIdx + 1).trim();
  if (!name || NON_REGISTRY_SPEC_RE.test(range)) return null;
  return name;
}

/**
 * Zero-dependency parser for Yarn Classic (v1) and Yarn Berry (v2/v3/v4) `yarn.lock` files.
 */
export class YarnLockfileAdapter implements LockfileAdapter {
  readonly name = "yarn";
  readonly filenames = ["yarn.lock"] as const;

  parse(content: string, relativePath: string): LockfileDependency[] {
    const out: LockfileDependency[] = [];
    const seen = new Set<string>();
    const lines = content.split(/\r?\n/);

    let currentNames: string[] = [];
    let currentVersion: string | null = null;

    const flush = (): void => {
      if (currentNames.length > 0 && currentVersion) {
        for (const name of currentNames) {
          const key = `${name.toLowerCase()}@${currentVersion}`;
          if (!seen.has(key)) {
            seen.add(key);
            out.push({
              name,
              version: currentVersion,
              sourceFile: relativePath,
              ecosystem: "npm",
            });
          }
        }
      }
      currentNames = [];
      currentVersion = null;
    };

    for (const rawLine of lines) {
      if (!rawLine.trim() || rawLine.trim().startsWith("#")) continue;

      if (!/^\s/.test(rawLine) && rawLine.trim().endsWith(":")) {
        flush();
        const header = rawLine.trim().slice(0, -1);
        const names = new Set<string>();
        for (const part of header.split(",")) {
          const name = parseDescriptorName(part);
          if (name) names.add(name);
        }
        currentNames = [...names];
        continue;
      }

      // Match Yarn v1 (`  version "4.17.21"`) and Yarn Berry (`  version: 4.17.21`).
      const verMatch = rawLine.match(/^\s{2,4}version(?::\s+|\s+)['"]?([^'"\s]+)['"]?\s*$/);
      if (verMatch && currentNames.length > 0) {
        const ver = verMatch[1]!.trim();
        if (/^\d+\.\d+/.test(ver)) {
          currentVersion = ver;
        }
      }
    }
    flush();

    return out;
  }
}
