import { describe, expect, it } from "vitest";
import { extractClaimsFromMarkdown } from "../src/extractor/markdown-extractor.js";

describe("PHP/Composer claim extraction", () => {
  it("extracts Composer vendor/pkg@ver and Go module paths alongside npm scoped packages", () => {
    const md =
      "Affected: `laravel/framework@11.31.0`, `guzzlehttp/guzzle@7.9.2`, `github.com/gin-gonic/gin@1.10.0`, and `@hono/node-server@1.13.7.`";
    const claims = extractClaimsFromMarkdown(md);
    expect(claims.dependencies).toEqual([
      { name: "laravel/framework", claimedVersion: "11.31.0", raw: "laravel/framework@11.31.0" },
      { name: "guzzlehttp/guzzle", claimedVersion: "7.9.2", raw: "guzzlehttp/guzzle@7.9.2" },
      { name: "github.com/gin-gonic/gin", claimedVersion: "1.10.0", raw: "github.com/gin-gonic/gin@1.10.0" },
      { name: "@hono/node-server", claimedVersion: "1.13.7", raw: "@hono/node-server@1.13.7" },
    ]);
  });

  it("extracts and normalizes :: qualified calls for PHP/C++/Rust", () => {
    const md = "Bypass in `AuthService::verifyToken($tok)` via method `TokenVerifier::check()`.";
    const claims = extractClaimsFromMarkdown(md);
    expect(claims.symbols).toContain("AuthService.verifyToken");
    expect(claims.symbols).toContain("TokenVerifier.check");
  });
});
