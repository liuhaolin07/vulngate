import { describe, expect, it } from "vitest";
import { KotlinAdapter } from "../src/languages/kotlin.js";
import { createDefaultLanguageRegistry } from "../src/languages/registry.js";

describe("KotlinAdapter", () => {
  const adapter = new KotlinAdapter();

  it("exposes Kotlin extensions and registers in the default registry", () => {
    expect(adapter.name).toBe("kotlin");
    expect(adapter.extensions).toEqual([".kt", ".kts"]);

    const registry = createDefaultLanguageRegistry();
    expect(registry.resolve("src/main/kotlin/Auth.kt")?.name).toBe("kotlin");
    expect(registry.resolve("build.gradle.kts")?.name).toBe("kotlin");
    expect(registry.resolve("src/Auth.java")?.name).toBe("java");
  });

  it("extracts classes, data/sealed/enum classes, objects, interfaces, and fun/suspend fun with qualification", () => {
    const code = `@file:JvmName("AuthSymbols")

package demo.auth

data class AuthResult(val ok: Boolean, val token: String)

sealed class AuthState {
    data class SignedIn(val user: String) : AuthState()
    object Anonymous : AuthState()
}

interface TokenValidator {
    fun validate(token: String): Boolean
}

object SessionCache {
    fun clear() {}
}

enum class Role { USER, ADMIN }

class AuthController(
    private val validator: TokenValidator,
) {
    @PostMapping("/verify")
    suspend fun verifyToken(@Body token: String): AuthResult {
        val literal = "fun fakeInsideString() {}"
        return AuthResult(validator.validate(token), token)
    }

    override fun toString(): String = "AuthController"
}

suspend fun topLevelFetch(id: String): String = id
fun <T> identity(value: T): T = value
fun String.maskToken(): String = take(2)
`;
    const syms = adapter.extractSymbols(code, "src/main/kotlin/Auth.kt");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);

    expect(qualified).toContain("class:AuthResult");
    expect(qualified).toContain("class:AuthState");
    expect(qualified).toContain("class:SignedIn");
    expect(qualified).toContain("class:Anonymous");
    expect(qualified).toContain("interface:TokenValidator");
    expect(qualified).toContain("method:TokenValidator.validate");
    expect(qualified).toContain("class:SessionCache");
    expect(qualified).toContain("method:SessionCache.clear");
    expect(qualified).toContain("class:Role");
    expect(qualified).toContain("class:AuthController");
    expect(qualified).toContain("method:AuthController.verifyToken");
    expect(qualified).toContain("method:AuthController.toString");

    expect(qualified).toContain("function:topLevelFetch");
    expect(qualified).toContain("function:identity");
    expect(qualified).toContain("function:maskToken");
    expect(qualified).not.toContain("method:Role.topLevelFetch");
    expect(qualified).not.toContain("method:AuthResult.topLevelFetch");
    expect(qualified).not.toContain("function:fakeInsideString");

    const verify = syms.find((s) => s.qualifiedName === "AuthController.verifyToken");
    expect(verify).toMatchObject({
      name: "verifyToken",
      kind: "method",
      filePath: "src/main/kotlin/Auth.kt",
      startLine: 26,
      endLine: 26,
    });
  });

  it("handles next-line braces and bodyless classes without leaking scope", () => {
    const code = `class First
{
    fun insideFirst(): Int {
        return 1
    }
}
data class Second(val value: Int)
class Third
fun afterBodyless() = Unit
`;
    const syms = adapter.extractSymbols(code, "src/Braces.kt");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);

    expect(qualified).toContain("class:First");
    expect(qualified).toContain("method:First.insideFirst");
    expect(qualified).toContain("class:Second");
    expect(qualified).toContain("class:Third");
    expect(qualified).toContain("function:afterBodyless");
    expect(qualified).not.toContain("method:Second.afterBodyless");
    expect(qualified).not.toContain("method:Third.afterBodyless");
  });

  it("skips line, nested block comments, string/char literals, and annotations", () => {
    const code = `// class FakeLineComment { fun fakeLine() {} }
/*
class FakeBlockComment {
    fun ghostMethod() {}
}
*/
/* outer /* nested class FakeNested {} */ still in comment */

val rawString = """
class FakeRawClass {
    fun fakeRawFun() {}
}
"""
val escaped = "class FakeEscaped { \\" }"
val braceChar = '{'
val closeBraceChar = '}'

@Composable
@Deprecated("use other")
class AnnotatedService {
    @Suppress("UNUSED_PARAMETER")
    fun realMethod(input: String): String {
        val text = """} fun fakeTriple() {"""
        val extraOpen = "{{ {{"
        return input
    }
}

@Composable fun inlineAnnotated(): Int = 1
fun afterAnnotated(): Int = 2
`;
    const syms = adapter.extractSymbols(code, "src/Comments.kt");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);

    expect(qualified).toEqual([
      "class:AnnotatedService",
      "method:AnnotatedService.realMethod",
      "function:inlineAnnotated",
      "function:afterAnnotated",
    ]);
  });

  it("handles CRLF input and empty or comment-only content safely", () => {
    expect(adapter.extractSymbols("", "empty.kt")).toEqual([]);
    expect(adapter.extractSymbols("   \n// only comment\n/* block */\n", "comment.kts")).toEqual([]);

    const crlf = adapter.extractSymbols("class Service\r\n{\r\n    suspend fun run(): Int = 1\r\n}\r\n", "Service.kt");
    expect(crlf.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "class:Service",
      "method:Service.run",
    ]);
  });
});
