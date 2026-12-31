import { describe, expect, it } from "vitest";
import { CSharpAdapter } from "../src/languages/csharp.js";

describe("CSharpAdapter", () => {
  const adapter = new CSharpAdapter();

  it("extracts classes, records, interfaces, enums, async methods, and skips comments/strings", () => {
    const code = `namespace Demo.Security;

// public class FakeCommentClass {}
/*
public class FakeBlockClass {
    public void GhostMethod() {}
}
*/

public record AuthResult(bool Ok, string User);

public interface ITokenValidator
{
    bool ValidateToken(string token);
}

public sealed class AuthController
{
    [HttpPost]
    public async Task<AuthResult> VerifyAsync(string jwt)
    {
        var msg = "public void NotAMethod() {}";
        return await Task.FromResult(new AuthResult(true, msg));
    }

    private static bool IsExpired(DateTime exp) => exp < DateTime.UtcNow;
}

public enum AccessLevel
{
    Read,
    Admin
}
`;
    const syms = adapter.extractSymbols(code, "src/AuthController.cs");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);

    expect(qualified).toContain("class:AuthResult");
    expect(qualified).toContain("interface:ITokenValidator");
    expect(qualified).toContain("class:AuthController");
    expect(qualified).toContain("method:AuthController.VerifyAsync");
    expect(qualified).toContain("method:AuthController.IsExpired");
    expect(qualified).toContain("class:AccessLevel");

    expect(qualified).not.toContain("class:FakeCommentClass");
    expect(qualified).not.toContain("class:FakeBlockClass");
    expect(qualified).not.toContain("method:FakeBlockClass.GhostMethod");
    expect(qualified).not.toContain("method:AuthController.NotAMethod");
  });

  it("handles empty input safely", () => {
    expect(adapter.extractSymbols("", "empty.cs")).toEqual([]);
  });
});
