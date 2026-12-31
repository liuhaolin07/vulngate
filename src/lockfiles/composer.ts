import type { LockfileAdapter, LockfileDependency } from "../types.js";

// Composer platform requirements have no `vendor/` slash (unlike real packages such as phpunit/phpunit or composer/semver).
const PLATFORM_DEP_RE = /^(?:php(?:-[a-z0-9-]+)?|hhvm|composer(?:-[a-z0-9-]+)?|ext-[a-z0-9_.-]+|lib-[a-z0-9_.-]+)$/i;

function normalizeLockedVersion(raw: string): string {
  return raw.trim().replace(/^v(?=\d)/i, "");
}

function cleanConstraintVersion(raw: string): string | null {
  const firstBranch = raw.split(/\|+/)[0]?.trim() ?? "";
  if (!firstBranch || firstBranch === "*" || /^dev-/i.test(firstBranch)) {
    return null;
  }
  const cleaned = firstBranch
    .split(/[\s,]+/)[0]
    ?.trim()
    .replace(/^[~^>=<]+/, "")
    .replace(/^v(?=\d)/i, "");
  if (!cleaned || cleaned.includes("*") || !/^\d/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

/**
 * Dependency adapter for PHP Composer (`composer.json` and `composer.lock`).
 */
export class ComposerLockfileAdapter implements LockfileAdapter {
  readonly name = "composer";
  readonly filenames = ["composer.json", "composer.lock"] as const;

  parse(content: string, relativePath: string): LockfileDependency[] {
    const out: LockfileDependency[] = [];
    const base = relativePath.split("/").pop()?.toLowerCase() ?? "";
    if (!content.trim()) return out;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(content) as Record<string, unknown>;
    } catch {
      return out;
    }
    if (!parsed || typeof parsed !== "object") return out;

    if (base === "composer.lock") {
      for (const section of ["packages", "packages-dev"]) {
        const list = parsed[section];
        if (!Array.isArray(list)) continue;
        for (const item of list) {
          if (!item || typeof item !== "object") continue;
          const entry = item as { name?: unknown; version?: unknown };
          if (typeof entry.name !== "string" || typeof entry.version !== "string") continue;
          const name = entry.name.trim();
          const version = normalizeLockedVersion(entry.version);
          if (!name || !version) continue;
          out.push({
            name,
            version,
            sourceFile: relativePath,
            ecosystem: "other",
          });
        }
      }
      return out;
    }

    if (base === "composer.json") {
      for (const section of ["require", "require-dev"]) {
        const map = parsed[section];
        if (!map || typeof map !== "object" || Array.isArray(map)) continue;
        for (const [rawName, rawVer] of Object.entries(map as Record<string, unknown>)) {
          if (typeof rawVer !== "string") continue;
          const name = rawName.trim();
          if (!name || PLATFORM_DEP_RE.test(name)) continue;
          const version = cleanConstraintVersion(rawVer);
          if (!version) continue;
          out.push({
            name,
            version,
            sourceFile: relativePath,
            ecosystem: "other",
          });
        }
      }
    }

    return out;
  }
}
