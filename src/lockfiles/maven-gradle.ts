import type { LockfileAdapter, LockfileDependency } from "../types.js";

const POM_PROPERTIES_BLOCK_RE = /<properties\b[^>]*>([\s\S]*?)<\/properties>/gi;
const POM_PROP_ENTRY_RE = /<([A-Za-z0-9._-]+)>\s*([^<]+?)\s*<\/\1>/g;
const POM_DEP_BLOCK_RE = /<dependency\b[^>]*>([\s\S]*?)<\/dependency>/gi;
const POM_GROUP_RE = /<groupId>\s*([^<\s]+)\s*<\/groupId>/i;
const POM_ARTIFACT_RE = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>/i;
const POM_VERSION_RE = /<version>\s*([^<\s]+)\s*<\/version>/i;
const PROP_REF_RE = /\$\{([^}]+)\}/g;

// Matches Groovy & Kotlin DSL: implementation("org.apache.logging.log4j:log4j-core:2.14.1") or implementation 'g:a:v'
const GRADLE_COORD_RE =
  /["']([A-Za-z0-9._-]+):([A-Za-z0-9._-]+):([0-9][A-Za-z0-9._+-]*)["']/g;

function interpolate(raw: string, props: Map<string, string>): string {
  return raw.replace(PROP_REF_RE, (_, key: string) => props.get(key.trim()) ?? `\${${key}}`);
}

function cleanMavenVersion(raw: string): string {
  return raw.trim().replace(/^[[(]|[\])]$/g, "").split(",")[0]?.trim() ?? raw.trim();
}

/**
 * Dependency adapter for JVM ecosystems: Maven (`pom.xml` with `<properties>` interpolation)
 * and Gradle (`build.gradle`, `build.gradle.kts`).
 */
export class JvmLockfileAdapter implements LockfileAdapter {
  readonly name = "jvm";
  readonly filenames = ["pom.xml", "build.gradle", "build.gradle.kts"] as const;

  parse(content: string, relativePath: string): LockfileDependency[] {
    const out: LockfileDependency[] = [];
    const base = relativePath.split("/").pop()?.toLowerCase() ?? "";

    if (base === "pom.xml") {
      // Collect <properties> for `${foo.version}` resolution.
      const props = new Map<string, string>();
      for (const block of content.matchAll(POM_PROPERTIES_BLOCK_RE)) {
        for (const entry of (block[1] ?? "").matchAll(POM_PROP_ENTRY_RE)) {
          const k = entry[1]!;
          const v = entry[2]!.trim();
          props.set(k, v);
        }
      }
      // Also support `<project.version>` fallback from top-level `<version>`.
      const topNoDeps = content.replace(/<dependencies\b[\s\S]*?<\/dependencies>/gi, "");
      const projVer = topNoDeps.match(/<\/artifactId>\s*<version>\s*([^<\s]+)\s*<\/version>/i)?.[1];
      if (projVer) props.set("project.version", projVer);

      for (const depMatch of content.matchAll(POM_DEP_BLOCK_RE)) {
        const body = depMatch[1] ?? "";
        const groupId = body.match(POM_GROUP_RE)?.[1];
        const artifactId = body.match(POM_ARTIFACT_RE)?.[1];
        const rawVer = body.match(POM_VERSION_RE)?.[1];
        if (!artifactId || !rawVer) continue;
        const resolved = cleanMavenVersion(interpolate(rawVer, props));
        if (resolved.includes("${")) continue; // Unresolved placeholder — skip rather than false-contradict.
        out.push({
          name: artifactId,
          version: resolved,
          sourceFile: relativePath,
          ecosystem: "other",
        });
        if (groupId) {
          out.push({
            name: `${groupId}:${artifactId}`,
            version: resolved,
            sourceFile: relativePath,
            ecosystem: "other",
          });
        }
      }
      return out;
    }

    if (base === "build.gradle" || base === "build.gradle.kts") {
      for (const m of content.matchAll(GRADLE_COORD_RE)) {
        const groupId = m[1]!;
        const artifactId = m[2]!;
        const version = m[3]!;
        out.push({
          name: artifactId,
          version,
          sourceFile: relativePath,
          ecosystem: "other",
        });
        out.push({
          name: `${groupId}:${artifactId}`,
          version,
          sourceFile: relativePath,
          ecosystem: "other",
        });
      }
    }

    return out;
  }
}
