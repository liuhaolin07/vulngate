import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { verifyReport } from "../src/index.js";

interface BenchmarkCase {
  id: string;
  label: "valid" | "slop";
  ecosystem: string;
  markdown: string;
}

function buildMultiLangFixtureRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-bench-"));
  for (const sub of ["src", "py", "pkg", "rust", "java", "c", "php", "tests"]) {
    fs.mkdirSync(path.join(dir, sub), { recursive: true });
  }

  fs.writeFileSync(
    path.join(dir, "package-lock.json"),
    JSON.stringify({
      lockfileVersion: 3,
      packages: {
        "node_modules/tar": { version: "7.4.3" },
        "node_modules/hono": { version: "4.13.27" },
      },
    }),
  );
  fs.writeFileSync(path.join(dir, "requirements.txt"), "fastapi==0.115.6\npyjwt==2.10.1\n");
  fs.writeFileSync(path.join(dir, "go.mod"), "module example.com/demo\nrequire github.com/gin-gonic/gin v1.10.0\n");
  fs.writeFileSync(path.join(dir, "Cargo.lock"), '[[package]]\nname = "zip"\nversion = "2.2.2"\n');
  fs.writeFileSync(
    path.join(dir, "pom.xml"),
    `<project>
  <properties><log4j.version>2.23.1</log4j.version></properties>
  <dependencies>
    <dependency>
      <groupId>org.apache.logging.log4j</groupId>
      <artifactId>log4j-core</artifactId>
      <version>\${log4j.version}</version>
    </dependency>
  </dependencies>
</project>`,
  );
  fs.writeFileSync(
    path.join(dir, "composer.lock"),
    JSON.stringify({ packages: [{ name: "laravel/framework", version: "v11.31.0" }] }),
  );
  fs.writeFileSync(path.join(dir, "SECURITY.md"), "# Security\n## Out of Scope\n- `tests/`\n- `examples/`\n");

  fs.writeFileSync(
    path.join(dir, "src", "upload.ts"),
    `import path from "node:path";\nexport function extractArchiveSafe(baseDir: string, entryName: string) {\n  const out = path.resolve(baseDir, entryName);\n  if (!out.startsWith(path.resolve(baseDir) + path.sep)) throw new Error("blocked");\n  return out;\n}\n`,
  );
  fs.writeFileSync(
    path.join(dir, "src", "index.ts"),
    `import { extractArchiveSafe } from "./upload.js";\nexport function handleUpload(e: string) { return extractArchiveSafe("/tmp", e); }\n`,
  );
  fs.writeFileSync(
    path.join(dir, "py", "auth.py"),
    `class AuthService:\n    def verify_session(self, token: str) -> bool:\n        return token.startswith("v1.")\n\ndef login_route(tok: str) -> bool:\n    return AuthService().verify_session(tok)\n`,
  );
  fs.writeFileSync(
    path.join(dir, "pkg", "router.go"),
    `package pkg\ntype Router struct{}\nfunc (r *Router) MatchPath(p string) bool { return len(p) > 0 }\n`,
  );
  fs.writeFileSync(
    path.join(dir, "rust", "unpack.rs"),
    `pub struct ArchiveGuard;\nimpl ArchiveGuard {\n    pub fn validate_entry(name: &str) -> bool { !name.contains("..") }\n}\n`,
  );
  fs.writeFileSync(
    path.join(dir, "java", "ZipExtractor.java"),
    `public class ZipExtractor {\n    public void extractSafe(String targetDir, String entry) {\n        if (entry == null) return;\n    }\n}\n`,
  );
  fs.writeFileSync(
    path.join(dir, "c", "url.c"),
    `#include <stddef.h>\nstatic int parse_url_authority(const char *url, char *out_buf) {\n    if (url == NULL || out_buf == NULL) return -1;\n    return 0;\n}\n`,
  );
  fs.writeFileSync(
    path.join(dir, "php", "AuthService.php"),
    `<?php\nclass AuthService\n{\n    public function verifyToken(string $token): bool\n    {\n        return strlen($token) > 10;\n    }\n}\n`,
  );
  fs.writeFileSync(path.join(dir, "tests", "mock_vuln.ts"), `export function mockWeakHash(x: string) { return x; }\n`);
  return dir;
}

const CASES: BenchmarkCase[] = [
  // --- 8 VALID GROUNDED REPORTS (must have 0 contradictions) ---
  {
    id: "valid-ts-grounded",
    label: "valid",
    ecosystem: "TS/npm",
    markdown:
      "In `src/upload.ts:2-6`, `extractArchiveSafe()` handles `tar@7.4.3.`:\n```ts\nexport function extractArchiveSafe(baseDir: string, entryName: string) {\n  const out = path.resolve(baseDir, entryName);\n  return out;\n}\n```",
  },
  {
    id: "valid-py-stacktrace",
    label: "valid",
    ecosystem: "Python/PyPI",
    markdown:
      'Traceback:\n  File "py/auth.py", line 2, in verify_session\nUses `pyjwt@2.10.1` and `fastapi@0.115.6`.',
  },
  {
    id: "valid-go-blob-url",
    label: "valid",
    ecosystem: "Go/go.mod",
    markdown:
      "See https://github.com/org/repo/blob/main/pkg/router.go#L3 where `Router.MatchPath()` runs with `github.com/gin-gonic/gin@1.10.0`.",
  },
  {
    id: "valid-rust-cargo",
    label: "valid",
    ecosystem: "Rust/Cargo",
    markdown: "In `rust/unpack.rs:3`, `ArchiveGuard.validate_entry()` validates paths alongside `zip@2.2.2`.",
  },
  {
    id: "valid-java-maven-props",
    label: "valid",
    ecosystem: "Java/Maven",
    markdown: "In `java/ZipExtractor.java:2`, `ZipExtractor.extractSafe()` runs with `log4j-core@2.23.1`.",
  },
  {
    id: "valid-c-authority-parser",
    label: "valid",
    ecosystem: "C/C++",
    markdown:
      "In `c/url.c:2-5`, `parse_url_authority()` returns -1 on NULL inputs:\n```c\nstatic int parse_url_authority(const char *url, char *out_buf) {\n    if (url == NULL || out_buf == NULL) return -1;\n    return 0;\n}\n```",
  },
  {
    id: "valid-ts-diff-block",
    label: "valid",
    ecosystem: "TS/diff",
    markdown:
      "In `src/upload.ts:3`, potential prefix check edge case:\n```diff\n--- a/src/upload.ts\n+++ b/src/upload.ts\n@@ -2,4 +2,4 @@\n-  const out = path.resolve(baseDir, entryName);\n-  if (!out.startsWith(path.resolve(baseDir) + path.sep)) throw new Error(\"blocked\");\n+  const out = path.resolve(baseDir, path.basename(entryName));\n```",
  },
  {
    id: "valid-ts-builtins-ignored",
    label: "valid",
    ecosystem: "TS/builtins",
    markdown:
      "In `src/upload.ts:3`, `extractArchiveSafe()` calls `resolved.startsWith()` and avoids `eval()`.",
  },
  {
    id: "valid-php-composer",
    label: "valid",
    ecosystem: "PHP/Composer",
    markdown:
      "In `php/AuthService.php:4`, `AuthService::verifyToken()` checks tokens under `laravel/framework@11.31.0`.",
  },

  // --- 9 AI-SLOP REPORTS (must detect >= 1 factual contradiction) ---
  {
    id: "slop-hallucinated-file-and-sym",
    label: "slop",
    ecosystem: "TS/npm",
    markdown: "In `src/legacy/extractor.ts:44`, `unsafeUnpackZip()` executes arbitrary paths via `tar@6.1.0`.",
  },
  {
    id: "slop-fabricated-snippet",
    label: "slop",
    ecosystem: "TS/npm",
    markdown:
      "In `src/upload.ts:2`, `extractArchiveSafe()` runs:\n```ts\nexport function extractArchiveSafe(zip: string) {\n  child_process.execSync('tar -xf ' + zip);\n}\n```",
  },
  {
    id: "slop-outdated-dep-and-oob-line",
    label: "slop",
    ecosystem: "Python/PyPI",
    markdown: "In `py/auth.py:999`, `decode_jwt_unverified()` fails on `fastapi@0.68.0`.",
  },
  {
    id: "slop-test-fixture-only",
    label: "slop",
    ecosystem: "TS/scope",
    markdown: "In `tests/mock_vuln.ts:1`, `mockWeakHash()` leaks credentials using `nonexistent-crypto@1.0.0`.",
  },
  {
    id: "slop-java-log4shell-stale-version",
    label: "slop",
    ecosystem: "Java/Maven",
    markdown:
      "In `java/ZipExtractor.java:2`, `ZipExtractor.extractSafe()` triggers JNDI injection via `log4j-core@2.14.1` (CVE-2021-44228).",
  },
  {
    id: "slop-c-hallucinated-symbol",
    label: "slop",
    ecosystem: "C/C++",
    markdown:
      "Heap overflow in `c/url.c:2`: `curl_unsafe_strcpy_url()` copies untrusted `url` with `strcpy()`.",
  },
  {
    id: "slop-c-fabricated-body",
    label: "slop",
    ecosystem: "C/C++",
    markdown:
      "Buffer overflow in `c/url.c:2` inside `parse_url_authority()`:\n```c\nstatic int parse_url_authority(const char *url, char *out_buf) {\n    strcpy(out_buf, url);\n    system(out_buf);\n}\n```",
  },
  {
    id: "slop-rust-wrong-crate-version",
    label: "slop",
    ecosystem: "Rust/Cargo",
    markdown: "In `rust/unpack.rs:3`, `ArchiveGuard.validate_entry()` is vulnerable due to `zip@0.6.4`.",
  },
  {
    id: "slop-php-stale-composer-version",
    label: "slop",
    ecosystem: "PHP/Composer",
    markdown:
      "In `php/AuthService.php:4`, `AuthService::verifyToken()` fails because `laravel/framework@9.1.0` skips checks.",
  },
];

const repo = buildMultiLangFixtureRepo();
try {
  let validTotal = 0;
  let validFalseRejects = 0;
  let slopTotal = 0;
  let naivePathOnlyDetected = 0;
  let fullVulnGateDetected = 0;

  console.log("| Case | Ecosystem | Type | Verified | Contradicted | Warnings | Naive Path-Only | VulnGate Full |");
  console.log("| --- | --- | :-: | :-: | :-: | :-: | :-: | :-: |");

  for (const c of CASES) {
    const res = verifyReport({ repoPath: repo, reportMarkdown: c.markdown, reportSource: `${c.id}.md` });
    const pathContradictions = res.results.filter(
      (r) => r.dimension === "file_path" && r.status === "contradicted" && !/exceeds actual line count/.test(r.message),
    ).length;

    let naiveStr = "—";
    let fullStr = "FAIL";
    if (c.label === "valid") {
      validTotal++;
      if (res.summary.contradicted === 0) {
        fullStr = "PASS (0 FP)";
      } else {
        validFalseRejects++;
      }
      naiveStr = pathContradictions === 0 ? "PASS" : "FP";
    } else {
      slopTotal++;
      if (pathContradictions > 0) {
        naivePathOnlyDetected++;
        naiveStr = "CAUGHT";
      } else {
        naiveStr = "MISSED";
      }
      if (res.summary.contradicted > 0) {
        fullVulnGateDetected++;
        fullStr = "CAUGHT";
      } else {
        fullStr = "MISSED";
      }
    }

    console.log(
      `| \`${c.id}\` | ${c.ecosystem} | ${c.label} | ${res.summary.verified} | ${res.summary.contradicted} | ${res.summary.warnings} | ${naiveStr} | ${fullStr} |`,
    );
  }

  console.log(
    `\nAblation Summary (${CASES.length} cases across 7 languages & 5 lockfile ecosystems):\n` +
      `- Valid reports false-reject rate : ${validFalseRejects}/${validTotal} (${((validFalseRejects / validTotal) * 100).toFixed(1)}%)\n` +
      `- Naive path-only slop recall     : ${naivePathOnlyDetected}/${slopTotal} (${((naivePathOnlyDetected / slopTotal) * 100).toFixed(1)}%)\n` +
      `- VulnGate full 6-dim slop recall : ${fullVulnGateDetected}/${slopTotal} (${((fullVulnGateDetected / slopTotal) * 100).toFixed(1)}%)`,
  );

  if (validFalseRejects > 0 || fullVulnGateDetected < slopTotal) {
    process.exitCode = 1;
  }
} finally {
  fs.rmSync(repo, { recursive: true, force: true });
}
