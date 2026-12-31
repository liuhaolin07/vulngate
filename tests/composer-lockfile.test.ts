import { describe, expect, it } from "vitest";
import { ComposerLockfileAdapter } from "../src/lockfiles/composer.js";

describe("ComposerLockfileAdapter", () => {
  const adapter = new ComposerLockfileAdapter();

  it("parses composer.lock packages and packages-dev while normalizing leading v", () => {
    const lock = JSON.stringify({
      packages: [
        { name: "laravel/framework", version: "v11.31.0" },
        { name: "symfony/http-foundation", version: "7.2.1" },
      ],
      "packages-dev": [{ name: "phpunit/phpunit", version: "11.4.3" }],
    });
    const deps = adapter.parse(lock, "composer.lock");
    expect(deps).toEqual([
      { name: "laravel/framework", version: "11.31.0", sourceFile: "composer.lock", ecosystem: "other" },
      { name: "symfony/http-foundation", version: "7.2.1", sourceFile: "composer.lock", ecosystem: "other" },
      { name: "phpunit/phpunit", version: "11.4.3", sourceFile: "composer.lock", ecosystem: "other" },
    ]);
  });

  it("parses composer.json require and require-dev while skipping platform constraints and wildcards", () => {
    const manifest = JSON.stringify({
      require: {
        php: "^8.2",
        "ext-json": "*",
        "lib-curl": ">=7.60",
        "composer-runtime-api": "^2.2",
        "guzzlehttp/guzzle": "^7.9.2",
        "monolog/monolog": "~3.7.0 || ^4.0",
        "acme/unpinned": "dev-main",
      },
      "require-dev": {
        "phpunit/phpunit": "^11.0",
        "acme/any": "*",
      },
    });
    const deps = adapter.parse(manifest, "composer.json");
    expect(deps).toEqual([
      { name: "guzzlehttp/guzzle", version: "7.9.2", sourceFile: "composer.json", ecosystem: "other" },
      { name: "monolog/monolog", version: "3.7.0", sourceFile: "composer.json", ecosystem: "other" },
      { name: "phpunit/phpunit", version: "11.0", sourceFile: "composer.json", ecosystem: "other" },
    ]);
  });

  it("handles empty and malformed JSON safely", () => {
    expect(adapter.parse("", "composer.lock")).toEqual([]);
    expect(adapter.parse("{bad json", "composer.json")).toEqual([]);
  });
});
