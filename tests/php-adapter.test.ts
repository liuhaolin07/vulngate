import { describe, expect, it } from "vitest";
import { PhpAdapter } from "../src/languages/php.js";

describe("PhpAdapter", () => {
  const adapter = new PhpAdapter();

  it("extracts PSR-12 classes, traits, interfaces, enums, methods, and top-level functions", () => {
    const code = `<?php
namespace App\\Security;

// function fakeCommentedOut() {}
/*
class FakeInBlockComment {
    public function ghostMethod() {}
}
*/

#[AllowDynamicProperties]
final readonly class AuthService extends BaseService
{
    public function __construct(private readonly string $secret)
    {
        $hint = "class NotARealClass { function nope() {} }";
    }

    public static function &verifyToken(string $token): array
    {
        if (empty($token)) {
            return [];
        }
        return ['ok' => true];
    }
}

interface TokenVerifier
{
    public function check(string $raw): bool;
}

trait AuditLogger
{
    protected function recordEvent(string $msg): void {}
}

enum Role: string
{
    case Admin = 'admin';
    public function label(): string { return $this->value; }
}

function sanitize_input(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES, 'UTF-8');
}
`;
    const syms = adapter.extractSymbols(code, "src/AuthService.php");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);

    expect(qualified).toContain("class:AuthService");
    expect(qualified).toContain("method:AuthService.__construct");
    expect(qualified).toContain("method:AuthService.verifyToken");
    expect(qualified).toContain("interface:TokenVerifier");
    expect(qualified).toContain("method:TokenVerifier.check");
    expect(qualified).toContain("class:AuditLogger");
    expect(qualified).toContain("method:AuditLogger.recordEvent");
    expect(qualified).toContain("class:Role");
    expect(qualified).toContain("method:Role.label");
    expect(qualified).toContain("function:sanitize_input");

    expect(qualified).not.toContain("function:fakeCommentedOut");
    expect(qualified).not.toContain("class:FakeInBlockComment");
    expect(qualified).not.toContain("method:FakeInBlockComment.ghostMethod");
    expect(qualified).not.toContain("class:NotARealClass");
    expect(qualified).not.toContain("function:nope");
  });

  it("handles same-line opening braces and empty input safely", () => {
    expect(adapter.extractSymbols("", "empty.php")).toEqual([]);
    const syms = adapter.extractSymbols(
      "class Quick {\n  public function run(): void { echo '{'; }\n}\nfunction after(): void {}\n",
      "src/Quick.php",
    );
    expect(syms.map((s) => s.qualifiedName)).toEqual(["Quick", "Quick.run", "after"]);
  });
});
