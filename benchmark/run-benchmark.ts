import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { verifyReport, verifyReportsBatch } from "../src/index.js";
import type { ClaimResult } from "../src/types.js";

interface BenchmarkCase {
  id: string;
  label: "valid" | "slop";
  ecosystem: string;
  markdown: string;
}

type Factor = "path" | "line_bounds" | "ast_symbol" | "snippet_overlap" | "fabricated_calls" | "dependency";

function buildMultiLangFixtureRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-bench-"));
  for (const sub of ["src", "lib", "py", "pkg", "rust", "java", "c", "php", "rb", "cs", "kt", "scripts", "swift", "tests"]) {
    fs.mkdirSync(path.join(dir, sub), { recursive: true });
  }

  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "demo-gateway", version: "2.4.0", dependencies: { tar: "^7.4.3" } }),
  );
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
  fs.writeFileSync(
    path.join(dir, "Gemfile.lock"),
    "GEM\n  remote: https://rubygems.org/\n  specs:\n    rack (3.1.24)\n    sinatra (4.1.1)\n\nPLATFORMS\n  ruby\n",
  );
  fs.writeFileSync(
    path.join(dir, "yarn.lock"),
    `__metadata:\n  version: 8\n\n"@scope/auth@npm:^2.1.0, @scope/auth@npm:^2.2.0":\n  version: 2.2.3\n  resolution: "@scope/auth@npm:2.2.3"\n`,
  );
  fs.writeFileSync(
    path.join(dir, "pubspec.lock"),
    `packages:\n  http:\n    source: hosted\n    version: "1.2.1"\n`,
  );
  fs.writeFileSync(
    path.join(dir, "mix.lock"),
    `%{\n  "ex_doc_alias": {:hex, :ex_doc, "0.34.2", "abc", [:mix], [], "hexpm", "def"},\n  "phoenix": {:hex, :phoenix, "1.7.14", "abc", [:mix], [], "hexpm", "def"},\n}\n`,
  );
  fs.writeFileSync(
    path.join(dir, "deno.lock"),
    JSON.stringify({
      version: "4",
      jsr: { "@std/assert@1.0.6": {} },
      npm: { "react-dom@18.3.1_react@18.3.1": {} },
    }),
  );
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
    `<Project><ItemGroup><PackageVersion Include="Serilog" Version="3.1.1" /></ItemGroup></Project>\n`,
  );
  fs.writeFileSync(
    path.join(dir, "vcpkg.json"),
    JSON.stringify({ name: "demo-cpp", dependencies: [{ name: "openssl", "version>=": "3.2.1" }] }),
  );
  fs.writeFileSync(
    path.join(dir, "conanfile.txt"),
    `[requires]\nzlib/1.3.1@user/channel\n`,
  );
  fs.writeFileSync(
    path.join(dir, "CMakeLists.txt"),
    `cmake_minimum_required(VERSION 3.20)\nfind_package(Boost 1.83.0 REQUIRED)\n`,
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
    path.join(dir, "lib", "response.js"),
    `res.location = function location(url) {\n  return this.set("Location", String(url));\n};\nexports.parseHeader = (raw) => raw.trim();\n`,
  );
  fs.writeFileSync(
    path.join(dir, "py", "auth.py"),
    `class AuthService:\n    def verify_session(\n        self,\n        token: str,\n        strict: bool = True,\n    ) -> bool:\n        return token.startswith("v1.")\n\ndef login_route(tok: str) -> bool:\n    return AuthService().verify_session(tok)\n`,
  );
  fs.writeFileSync(
    path.join(dir, "pkg", "router.go"),
    `package pkg\ntype Router struct{}\nfunc (r *Router) MatchPath(\n\tp string,\n) bool { return len(p) > 0 }\n`,
  );
  fs.writeFileSync(
    path.join(dir, "rust", "unpack.rs"),
    `pub struct ArchiveGuard;\nimpl ArchiveGuard {\n    pub fn validate_entry(name: &str) -> bool { !name.contains("..") }\n}\n`,
  );
  fs.writeFileSync(
    path.join(dir, "java", "ZipExtractor.java"),
    `public class ZipExtractor {\n    public void extractSafe(String targetDir, String entry) {\n        if (entry == null) return;\n    }\n    String normalizeEntry(String raw) {\n        return raw.trim();\n    }\n}\n`,
  );
  fs.writeFileSync(
    path.join(dir, "c", "url.c"),
    `#include <stddef.h>\nstatic int parse_url_authority(const char *url, char *out_buf) {\n    if (url == NULL || out_buf == NULL) return -1;\n    return 0;\n}\n`,
  );
  fs.writeFileSync(
    path.join(dir, "php", "AuthService.php"),
    `<?php\nclass AuthService\n{\n    public function verifyToken(string $token): bool\n    {\n        return strlen($token) > 10;\n    }\n}\n`,
  );
  fs.writeFileSync(
    path.join(dir, "rb", "directory.rb"),
    `module App\n  class Directory\n    def safe_path?(raw)\n      !raw.include?("..")\n    end\n  end\nend\n`,
  );
  fs.writeFileSync(
    path.join(dir, "cs", "Headers.cs"),
    `namespace Demo;\npublic static class Headers\n{\n    public static bool TryAddSafe(string key, string value)\n    {\n        return !value.Contains("\\r");\n    }\n}\n`,
  );
  fs.writeFileSync(
    path.join(dir, "kt", "AuthService.kt"),
    `@Service\nclass AuthService {\n    companion object {\n        fun parseHeader(raw: String): String = raw.trim()\n    }\n    suspend fun verifyToken(token: String): Boolean = token.startsWith("v1.")\n}\n`,
  );
  fs.writeFileSync(
    path.join(dir, "scripts", "deploy.sh"),
    `#!/usr/bin/env bash\nencode_mask() {\n  local shift_by=3\n  local mask=$((1 << shift_by))\n  echo "Use cmd << EOF to pass stdin"\n  echo "$mask"\n}\ndeploy_service()\n{\n  echo "deploying"\n}\n`,
  );
  fs.writeFileSync(
    path.join(dir, "swift", "TokenVault.swift"),
    `actor TokenVault {\n    func validate(token: String) async -> Bool {\n        let re = #/func fakeInRegex() {}/#\n        return !token.isEmpty\n    }\n}\nextension TokenVault {\n    nonisolated func cacheKey(id: String) -> String { "k:\\(id)" }\n}\n`,
  );
  fs.writeFileSync(path.join(dir, "tests", "mock_vuln.ts"), `export function mockWeakHash(x: string) { return x; }\n`);
  return dir;
}

const CASES: BenchmarkCase[] = [
  // --- 13 VALID GROUNDED REPORTS across all 9 languages & 6 lockfile ecosystems (must have 0 contradictions) ---
  {
    id: "valid-ts-grounded",
    label: "valid",
    ecosystem: "TS/npm",
    markdown:
      "In `src/upload.ts:2-6`, `extractArchiveSafe()` handles `tar@7.4.3.`:\n```ts\nexport function extractArchiveSafe(baseDir: string, entryName: string) {\n  const out = path.resolve(baseDir, entryName);\n  return out;\n}\n```",
  },
  {
    id: "valid-js-commonjs-self-pkg",
    label: "valid",
    ecosystem: "JS/npm-self",
    markdown: "In `lib/response.js:1`, `res.location()` runs in `demo-gateway@2.4.0`.",
  },
  {
    id: "valid-py-stacktrace-multiline",
    label: "valid",
    ecosystem: "Python/PyPI",
    markdown:
      'Traceback:\n  File "py/auth.py", line 2, in verify_session\nCalls `codecs.lookup()` with `pyjwt@2.10.1` and `fastapi@0.115.6`.',
  },
  {
    id: "valid-go-blob-url-multiline",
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
    id: "valid-php-composer-stdlib",
    label: "valid",
    ecosystem: "PHP/Composer",
    markdown:
      "In `php/AuthService.php:4`, `AuthService::verifyToken()` and `parse_url()` run under `laravel/framework@11.31.0`.",
  },
  {
    id: "valid-ruby-gemfile-stdlib",
    label: "valid",
    ecosystem: "Ruby/Gemfile",
    markdown: "In `rb/directory.rb:3`, `Directory.safe_path?()` uses `File.expand_path()` on `rack@3.1.24`.",
  },
  {
    id: "valid-csharp-blob-and-poc",
    label: "valid",
    ecosystem: "C#/GHSA-PoC",
    markdown: [
      "### Details",
      "See <https://github.com/org/repo/blob/main/cs/Headers.cs#L4> (`Headers.TryAddSafe()`).",
      "",
      "### PoC",
      "```c#",
      "class Program { static void Main() { var x = 1; } }",
      "```",
      "```bash",
      "dotnet run",
      "```",
    ].join("\n"),
  },
  {
    id: "valid-java-pkg-private",
    label: "valid",
    ecosystem: "Java/pkg-priv",
    markdown: "In `java/ZipExtractor.java:5`, `ZipExtractor.normalizeEntry()` trims untrusted entry names.",
  },
  {
    id: "valid-ruby-hash-method",
    label: "valid",
    ecosystem: "Ruby/RDoc",
    markdown: "In `rb/directory.rb:3`, `App::Directory#safe_path?` checks traversal under `rack@3.1.24`.",
  },
  {
    id: "valid-kotlin-suspend-companion",
    label: "valid",
    ecosystem: "Kotlin",
    markdown: "In `kt/AuthService.kt:6`, `AuthService.verifyToken()` and `AuthService.parseHeader()` validate headers.",
  },
  {
    id: "valid-shell-bitshift-allman",
    label: "valid",
    ecosystem: "Shell/Bash",
    markdown: "In `scripts/deploy.sh:8`, `deploy_service()` runs after `encode_mask()` computes a bitmask.",
  },
  {
    id: "valid-swift-actor-extension",
    label: "valid",
    ecosystem: "Swift",
    markdown: "In `swift/TokenVault.swift:2`, `TokenVault.validate()` and `TokenVault.cacheKey()` handle tokens.",
  },
  {
    id: "valid-yarn-berry-scoped",
    label: "valid",
    ecosystem: "TS/Yarn-Berry",
    markdown: "In `src/upload.ts:2`, `extractArchiveSafe()` runs alongside `@scope/auth@2.2.3` from `yarn.lock`.",
  },
  {
    id: "valid-dart-pubspec-lock",
    label: "valid",
    ecosystem: "Dart/Pub",
    markdown: "In `src/upload.ts:2`, `extractArchiveSafe()` runs alongside `http@1.2.1` from `pubspec.lock`.",
  },
  {
    id: "valid-elixir-mix-lock-alias",
    label: "valid",
    ecosystem: "Elixir/Mix",
    markdown: "In `src/upload.ts:2`, `extractArchiveSafe()` ships with `phoenix@1.7.14` and `ex_doc@0.34.2`.",
  },
  {
    id: "valid-deno-v4-jsr-npm",
    label: "valid",
    ecosystem: "Deno/JSR+npm",
    markdown: "In `src/upload.ts:2`, `extractArchiveSafe()` uses `@std/assert@1.0.6` and `react-dom@18.3.1`.",
  },
  {
    id: "valid-nuget-pascalcase-lock",
    label: "valid",
    ecosystem: "C#/NuGet",
    markdown: "In `cs/Headers.cs:4`, `Headers.TryAddSafe()` runs with `Newtonsoft.Json@13.0.3` and `Serilog@3.1.1`.",
  },
  {
    id: "valid-cpp-vcpkg-conan-cmake",
    label: "valid",
    ecosystem: "C++/CMake+vcpkg",
    markdown: "In `c/url.c:2`, `parse_url_authority()` links `openssl@3.2.1`, `zlib@1.3.1`, and `Boost@1.83.0`.",
  },

  // --- 13 AI-SLOP REPORTS targeting individual factual dimensions (must detect >= 1 contradiction) ---
  {
    id: "slop-only-nonexistent-path",
    label: "slop",
    ecosystem: "TS/path",
    markdown: "Path traversal exists in `src/legacy/extractor.ts`.",
  },
  {
    id: "slop-only-oob-line",
    label: "slop",
    ecosystem: "Java/line",
    markdown: "Null dereference in `java/ZipExtractor.java:999` inside `ZipExtractor.normalizeEntry()`.",
  },
  {
    id: "slop-only-hallucinated-symbol",
    label: "slop",
    ecosystem: "C#/symbol",
    markdown: "CRLF injection in `cs/Headers.cs:4`: `Headers.BypassHeaderValidationUnsafe()` skips checks.",
  },
  {
    id: "slop-fabricated-snippet",
    label: "slop",
    ecosystem: "TS/snippet",
    markdown:
      "In `src/upload.ts:2`, `extractArchiveSafe()` runs:\n```ts\nexport function extractArchiveSafe(zip: string) {\n  child_process.execSync('tar -xf ' + zip);\n}\n```",
  },
  {
    id: "slop-c-fabricated-body",
    label: "slop",
    ecosystem: "C/calls",
    markdown:
      "Buffer overflow in `c/url.c:2` inside `parse_url_authority()`:\n```c\nstatic int parse_url_authority(const char *url, char *out_buf) {\n    strcpy(out_buf, url);\n    system(out_buf);\n}\n```",
  },
  {
    id: "slop-js-commonjs-fabricated-body",
    label: "slop",
    ecosystem: "JS/calls",
    markdown:
      "RCE in `lib/response.js:1` inside `res.location()`:\n```js\nres.location = function location(url) {\n  return spawnRedirect(execPayload(url));\n};\n```",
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
    markdown: "Heap overflow in `c/url.c:2`: `curl_unsafe_strcpy_url()` copies untrusted `url` with `strcpy()`.",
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
  {
    id: "slop-ruby-stale-gem-version",
    label: "slop",
    ecosystem: "Ruby/Gemfile",
    markdown: "In `rb/directory.rb:3`, `Directory.safe_path?()` is vulnerable on `rack@2.0.1`.",
  },
  {
    id: "slop-ruby-hash-hallucinated",
    label: "slop",
    ecosystem: "Ruby/RDoc",
    markdown: "In `rb/directory.rb:3`, `App::Directory#unsafe_eval_path` executes shell input.",
  },
  {
    id: "slop-kotlin-hallucinated-method",
    label: "slop",
    ecosystem: "Kotlin",
    markdown: "In `kt/AuthService.kt:6`, `AuthService.bypassJwtCheck()` skips signature validation.",
  },
  {
    id: "slop-shell-hallucinated-func",
    label: "slop",
    ecosystem: "Shell/Bash",
    markdown: "In `scripts/deploy.sh:8`, `exec_unquoted_eval()` injects shell commands.",
  },
  {
    id: "slop-swift-hallucinated-method",
    label: "slop",
    ecosystem: "Swift",
    markdown: "In `swift/TokenVault.swift:2`, `TokenVault.fakeInRegex()` bypasses actor isolation.",
  },
  {
    id: "slop-yarn-stale-version",
    label: "slop",
    ecosystem: "TS/Yarn-Berry",
    markdown: "In `src/upload.ts:2`, `extractArchiveSafe()` uses vulnerable `@scope/auth@1.0.2`.",
  },
  {
    id: "slop-dart-stale-pub-version",
    label: "slop",
    ecosystem: "Dart/Pub",
    markdown: "In `src/upload.ts:2`, `extractArchiveSafe()` pins vulnerable `http@0.13.0`.",
  },
  {
    id: "slop-elixir-stale-alias-version",
    label: "slop",
    ecosystem: "Elixir/Mix",
    markdown: "In `src/upload.ts:2`, `extractArchiveSafe()` depends on outdated `ex_doc@0.28.0`.",
  },
  {
    id: "slop-deno-stale-peer-version",
    label: "slop",
    ecosystem: "Deno/JSR+npm",
    markdown: "In `src/upload.ts:2`, `extractArchiveSafe()` bundles outdated `react-dom@18.2.0`.",
  },
  {
    id: "slop-nuget-stale-pascalcase",
    label: "slop",
    ecosystem: "C#/NuGet",
    markdown: "In `cs/Headers.cs:4`, `Headers.TryAddSafe()` deserializes via vulnerable `Newtonsoft.Json@12.0.1`.",
  },
  {
    id: "slop-cpp-stale-cmake-version",
    label: "slop",
    ecosystem: "C++/CMake",
    markdown: "In `c/url.c:2`, `parse_url_authority()` relies on vulnerable `Boost@1.70.0`.",
  },
];

function classifyContradiction(r: ClaimResult): Factor | null {
  if (r.status !== "contradicted") return null;
  if (r.dimension === "file_path") {
    return /exceeds actual line count/.test(r.message) ? "line_bounds" : "path";
  }
  if (r.dimension === "ast_symbol") return "ast_symbol";
  if (r.dimension === "code_snippet") {
    return /references call\(s\) absent from/.test(r.message) ? "fabricated_calls" : "snippet_overlap";
  }
  if (r.dimension === "dependency_version") return "dependency";
  return null;
}

const ALL_FACTORS: Factor[] = ["path", "line_bounds", "ast_symbol", "snippet_overlap", "fabricated_calls", "dependency"];

const PROGRESSIVE: { name: string; active: Factor[] }[] = [
  { name: "A0: Path Exists Only", active: ["path"] },
  { name: "A1: + Line Bounds", active: ["path", "line_bounds"] },
  { name: "A2: + Multi-Lang AST Symbols", active: ["path", "line_bounds", "ast_symbol"] },
  { name: "A3: + Token-Overlap Snippets", active: ["path", "line_bounds", "ast_symbol", "snippet_overlap"] },
  { name: "A4: + Fabricated-Call Verifier", active: ["path", "line_bounds", "ast_symbol", "snippet_overlap", "fabricated_calls"] },
  { name: "A5: + Lockfiles (Full Gate)", active: ALL_FACTORS },
];

const jsonOutIdx = process.argv.indexOf("--json");
const jsonOutPath = jsonOutIdx !== -1 ? process.argv[jsonOutIdx + 1] : undefined;

const repo = buildMultiLangFixtureRepo();
try {
  const perCase = CASES.map((c) => {
    const res = verifyReport({ repoPath: repo, reportMarkdown: c.markdown, reportSource: `${c.id}.md` });
    const hitFactors = new Set<Factor>();
    for (const r of res.results) {
      const f = classifyContradiction(r);
      if (f) hitFactors.add(f);
    }
    return { c, res, hitFactors };
  });

  const validCases = perCase.filter((x) => x.c.label === "valid");
  const slopCases = perCase.filter((x) => x.c.label === "slop");

  console.log(`### Per-Case Matrix (${CASES.length} cases across 12 languages & 12 lockfile ecosystems)\n`);
  console.log("| Case | Ecosystem | Type | Verified | Contradicted | Warnings | Factors Hit | Result |");
  console.log("| --- | --- | :-: | :-: | :-: | :-: | --- | :-: |");
  for (const { c, res, hitFactors } of perCase) {
    const ok = c.label === "valid" ? res.summary.contradicted === 0 : res.summary.contradicted > 0;
    console.log(
      `| \`${c.id}\` | ${c.ecosystem} | ${c.label} | ${res.summary.verified} | ${res.summary.contradicted} | ${res.summary.warnings} | ${[...hitFactors].join(", ") || "—"} | ${ok ? (c.label === "valid" ? "PASS (0 FP)" : "CAUGHT") : "FAIL"} |`,
    );
  }

  console.log("\n### Progressive Cumulative Ablation\n");
  console.log("| Configuration | Valid FP | Slop Recall | Delta Recall |");
  console.log("| --- | :-: | :-: | :-: |");
  const progressiveResults: Record<string, unknown>[] = [];
  let prevRecall = 0;
  for (const cfg of PROGRESSIVE) {
    const set = new Set(cfg.active);
    const validFp = validCases.filter((x) => [...x.hitFactors].some((f) => set.has(f))).length;
    const slopTp = slopCases.filter((x) => [...x.hitFactors].some((f) => set.has(f))).length;
    const recallPct = (slopTp / slopCases.length) * 100;
    const delta = recallPct - prevRecall;
    prevRecall = recallPct;
    console.log(
      `| ${cfg.name} | ${validFp}/${validCases.length} (${((validFp / validCases.length) * 100).toFixed(1)}%) | ${slopTp}/${slopCases.length} (${recallPct.toFixed(1)}%) | ${cfg.name.startsWith("A0") ? "baseline" : `+${delta.toFixed(1)} pp`} |`,
    );
    progressiveResults.push({
      config: cfg.name,
      valid_fp: validFp,
      valid_total: validCases.length,
      slop_tp: slopTp,
      slop_total: slopCases.length,
      slop_recall: Number((slopTp / slopCases.length).toFixed(4)),
    });
  }

  console.log("\n### Leave-One-Out (LOO) Ablation from Full Gate\n");
  console.log("| Removed Factor | Slop Recall | Missed When Removed | Unique Marginal Value |");
  console.log("| --- | :-: | :-: | --- |");
  const looResults: Record<string, unknown>[] = [];
  for (const removed of ALL_FACTORS) {
    const kept = new Set(ALL_FACTORS.filter((f) => f !== removed));
    const missedCases = slopCases.filter((x) => ![...x.hitFactors].some((f) => kept.has(f)));
    const slopTp = slopCases.length - missedCases.length;
    console.log(
      `| \`- ${removed}\` | ${slopTp}/${slopCases.length} (${((slopTp / slopCases.length) * 100).toFixed(1)}%) | ${missedCases.length} | ${missedCases.map((m) => `\`${m.c.id}\``).join(", ") || "covered by overlap"} |`,
    );
    looResults.push({
      removed,
      slop_tp: slopTp,
      slop_total: slopCases.length,
      missed_count: missedCases.length,
      missed_cases: missedCases.map((m) => m.c.id),
    });
  }

  const warningCases = perCase.filter((x) => x.res.summary.warnings > 0).length;
  const fullValidFp = validCases.filter((x) => x.res.summary.contradicted > 0).length;
  const fullSlopTp = slopCases.filter((x) => x.res.summary.contradicted > 0).length;

  // Policy & batch triage digest requirements validation
  const reportsDir = fs.mkdtempSync(path.join(os.tmpdir(), "vulngate-bench-batch-"));
  let policyChecks: Record<string, boolean> = {};
  try {
    fs.writeFileSync(
      path.join(reportsDir, "r1.md"),
      "In `tests/mock_vuln.ts`, `legacyStub()` and `fake_sym_q1()` fail with `ignored-lib@1.0.0`.",
    );
    fs.writeFileSync(
      path.join(reportsDir, "r2.md"),
      "In `scripts/deploy.sh`, `fake_sym_q1()` runs alongside `deploy_service()`.",
    );
    const batch = verifyReportsBatch({
      repoPath: repo,
      reportsDir,
      policy: {
        failOnRatio: 0.5,
        ignorePaths: ["tests/**"],
        ignoreSymbols: ["legacyStub"],
        ignoreDependencies: ["ignored-lib"],
        extraOutOfScope: ["scripts/deploy.sh"],
      },
    });
    const r1 = batch.reports.find((r) => r.reportSource === "r1.md")!;
    const r2 = batch.reports.find((r) => r.reportSource === "r2.md")!;
    policyChecks = {
      ignore_paths_drops_file_and_scope: !r1.results.some((x) => x.claim.includes("tests/mock_vuln.ts")),
      ignore_symbols_drops_legacy: !r1.results.some((x) => x.claim === "legacyStub"),
      ignore_dependencies_drops_pkg: !r1.results.some((x) => x.claim.startsWith("ignored-lib@")),
      extra_out_of_scope_warns: r2.results.some((x) => x.dimension === "security_scope" && x.claim === "scripts/deploy.sh"),
      batch_digest_counts_repeated_claim:
        batch.dimensionBreakdown.ast_symbol === 2 &&
        batch.topContradictedClaims[0]?.claim === "fake_sym_q1" &&
        batch.topContradictedClaims[0]?.count === 2,
      shell_allman_verified_in_batch: r2.results.some(
        (x) => x.dimension === "ast_symbol" && x.claim === "deploy_service" && x.status === "verified",
      ),
    };
  } finally {
    fs.rmSync(reportsDir, { recursive: true, force: true });
  }

  console.log("\n### Policy & Batch Digest Requirements\n");
  for (const [k, ok] of Object.entries(policyChecks)) {
    console.log(`- \`${k}\`: ${ok ? "PASS" : "FAIL"}`);
  }

  console.log(
    `\nFull Gate Summary (${CASES.length} cases across 12 languages & 12 lockfile ecosystems):\n` +
      `- Valid reports false-reject rate : ${fullValidFp}/${validCases.length} (${((fullValidFp / validCases.length) * 100).toFixed(1)}%)\n` +
      `- Full gate slop recall           : ${fullSlopTp}/${slopCases.length} (${((fullSlopTp / slopCases.length) * 100).toFixed(1)}%)\n` +
      `- Cases with scope/reachability warnings: ${warningCases}/${CASES.length}`,
  );

  if (jsonOutPath) {
    const payload = {
      suite_size: CASES.length,
      languages_covered: 12,
      lockfile_ecosystems_covered: 12,
      valid_total: validCases.length,
      valid_false_rejects: fullValidFp,
      slop_total: slopCases.length,
      slop_detected: fullSlopTp,
      warning_cases: warningCases,
      progressive: progressiveResults,
      leave_one_out: looResults,
      policy_and_batch_checks: policyChecks,
      cases: perCase.map(({ c, res, hitFactors }) => ({
        id: c.id,
        label: c.label,
        ecosystem: c.ecosystem,
        verified: res.summary.verified,
        contradicted: res.summary.contradicted,
        warnings: res.summary.warnings,
        factors_hit: [...hitFactors],
      })),
    };
    fs.mkdirSync(path.dirname(path.resolve(jsonOutPath)), { recursive: true });
    fs.writeFileSync(jsonOutPath, JSON.stringify(payload, null, 2) + "\n", "utf-8");
    console.log(`\nWrote JSON results to ${jsonOutPath}`);
  }

  if (fullValidFp > 0 || fullSlopTp < slopCases.length || Object.values(policyChecks).some((v) => !v)) {
    process.exitCode = 1;
  }
} finally {
  fs.rmSync(repo, { recursive: true, force: true });
}
