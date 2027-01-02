import type { LockfileAdapter, LockfileDependency } from "../types.js";

function stripHclComments(content: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i]!;
    const next = content[i + 1];

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        out += ch;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      } else if (ch === "\n") {
        out += ch;
      }
      continue;
    }

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    if (ch === "#" || (ch === "/" && next === "/")) {
      inLineComment = true;
      if (ch === "/") i++;
      continue;
    }

    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i++;
      continue;
    }

    out += ch;
  }

  return out;
}

const PROVIDER_HEADER_RE = /\bprovider\s+"([^"]+)"\s*\{/g;
const VERSION_ATTR_RE = /^\s*version\s*=\s*"([^"]+)"/m;

function findClosingBrace(text: string, openBraceIdx: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = openBraceIdx; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Zero-dependency lockfile adapter for Terraform `.terraform.lock.hcl`.
 * Emits both full registry addresses (e.g. `registry.terraform.io/hashicorp/aws`)
 * and short `namespace/type` aliases (e.g. `hashicorp/aws`) so vulnerability
 * reports using either naming convention verify accurately.
 */
export class TerraformLockfileAdapter implements LockfileAdapter {
  readonly name = "terraform-lockfile";
  readonly filenames = [".terraform.lock.hcl"] as const;

  parse(content: string, relativePath: string): LockfileDependency[] {
    if (!content.trim()) return [];

    const cleaned = stripHclComments(content);
    const out: LockfileDependency[] = [];
    const seen = new Set<string>();

    const add = (name: string, version: string): void => {
      const key = `${name.toLowerCase()}@${version}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({
        name,
        version,
        sourceFile: relativePath,
        ecosystem: "other",
      });
    };

    for (const match of cleaned.matchAll(PROVIDER_HEADER_RE)) {
      const fullAddress = match[1]?.trim();
      if (!fullAddress || match.index === undefined) continue;

      const openIdx = match.index + match[0].length - 1;
      const closeIdx = findClosingBrace(cleaned, openIdx);
      if (closeIdx === -1) continue;

      const body = cleaned.slice(openIdx + 1, closeIdx);
      const verMatch = VERSION_ATTR_RE.exec(body);
      const version = verMatch?.[1]?.trim();
      if (!version) continue;

      add(fullAddress, version);

      const segments = fullAddress.split("/").filter(Boolean);
      if (segments.length >= 3) {
        const shortName = segments.slice(-2).join("/");
        add(shortName, version);
      }
    }

    return out;
  }
}
