import type { LockfileAdapter, LockfileDependency } from "../types.js";

function cleanRangeVersion(raw: string): string {
  return raw.trim().replace(/^[~^>=<v\s]+/, "");
}

function isLocalOrNonRegistrySpec(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  return (
    lower.startsWith("file:") ||
    lower.startsWith("link:") ||
    lower.startsWith("workspace:") ||
    lower.startsWith("portal:") ||
    lower.startsWith("patch:") ||
    lower.startsWith("git+") ||
    lower.startsWith("git://") ||
    lower.startsWith("http://") ||
    lower.startsWith("https://")
  );
}

export class NpmLockfileAdapter implements LockfileAdapter {
  readonly name = "npm";
  readonly filenames = ["package.json", "package-lock.json", "pnpm-lock.yaml"] as const;

  parse(content: string, relativePath: string): LockfileDependency[] {
    const out: LockfileDependency[] = [];
    const base = relativePath.split("/").pop()?.toLowerCase() ?? "";

    if (base === "package.json") {
      try {
        const pkg = JSON.parse(content) as Record<string, unknown>;
        // Index the repository's own package name/version (e.g. `express@5.3.0`, `marked@18.4.5`).
        if (typeof pkg.name === "string" && typeof pkg.version === "string" && pkg.name.trim() && pkg.version.trim()) {
          out.push({
            name: pkg.name.trim(),
            version: cleanRangeVersion(pkg.version),
            sourceFile: relativePath,
            ecosystem: "npm",
          });
        }
        for (const section of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
          const map = pkg[section];
          if (!map || typeof map !== "object") continue;
          for (const [name, ver] of Object.entries(map as Record<string, unknown>)) {
            if (typeof ver === "string" && !isLocalOrNonRegistrySpec(ver)) {
              out.push({
                name,
                version: ver.trim().replace(/^v(?=\d)/i, ""),
                sourceFile: relativePath,
                ecosystem: "npm",
              });
            }
          }
        }
      } catch {
        // Ignore invalid JSON gracefully.
      }
      return out;
    }

    if (base === "package-lock.json") {
      try {
        const lock = JSON.parse(content) as Record<string, unknown>;
        const packages = lock.packages as Record<string, { version?: string }> | undefined;
        if (packages && typeof packages === "object") {
          for (const [pkgPath, meta] of Object.entries(packages)) {
            if (!pkgPath || !meta?.version) continue;
            const idx = pkgPath.lastIndexOf("node_modules/");
            if (idx === -1) continue;
            const name = pkgPath.slice(idx + "node_modules/".length);
            if (!name) continue;
            out.push({
              name,
              version: String(meta.version),
              sourceFile: relativePath,
              ecosystem: "npm",
            });
          }
        }
        const deps = lock.dependencies as Record<string, { version?: string }> | undefined;
        if (deps && typeof deps === "object") {
          for (const [name, meta] of Object.entries(deps)) {
            if (meta?.version) {
              out.push({
                name,
                version: String(meta.version),
                sourceFile: relativePath,
                ecosystem: "npm",
              });
            }
          }
        }
      } catch {
        // Ignore malformed lockfile gracefully.
      }
      return out;
    }

    if (base === "pnpm-lock.yaml") {
      // Match entries like `  tar@7.4.3:` or `  '/lodash@4.17.21':` or `'@scope/pkg@1.2.3':`
      const re = /^\s+['"]?\/?((?:@[a-z0-9._-]+\/)?[a-z0-9._-]+)@(\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?)['"]?:/gm;
      for (const m of content.matchAll(re)) {
        out.push({
          name: m[1]!,
          version: m[2]!,
          sourceFile: relativePath,
          ecosystem: "npm",
        });
      }
    }

    return out;
  }
}
