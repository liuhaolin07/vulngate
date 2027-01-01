import { describe, expect, it } from "vitest";
import { SwiftAdapter } from "../src/languages/swift.js";

describe("SwiftAdapter", () => {
  const adapter = new SwiftAdapter();

  it("extracts classes, structs, actors, enums, protocols, functions, and methods", () => {
    const code = [
      "import Foundation",
      "",
      "// func fakeCommentedOut() {}",
      "/*",
      " class FakeInBlockComment {",
      "   func ghostMethod() {}",
      " }",
      "*/",
      "",
      "@MainActor",
      "public final class AuthService: BaseService {",
      "    private let token: String",
      "    init(token: String) { self.token = token }",
      "",
      "    func verifyToken(_ raw: String) -> Bool {",
      "        if raw.isEmpty { return false }",
      "        return true",
      "    }",
      "",
      "    static func makeDefault() -> AuthService {",
      '        AuthService(token: "demo")',
      "    }",
      "}",
      "",
      "struct TokenPair {",
      "    func refresh<T: Equatable>(_ newValue: T) {}",
      "}",
      "",
      "actor SessionStore {",
      "    func reset() {}",
      "}",
      "",
      "enum Role: String {",
      "    case admin",
      "    func label() -> String { rawValue }",
      "}",
      "",
      "protocol TokenVerifier {",
      "    func check(_ token: String) -> Bool",
      "}",
      "",
      "extension AuthService {",
      "    func auditLog() {}",
      "}",
      "",
      "func sanitizeInput(_ value: String) -> String {",
      "    value.trimmingCharacters(in: .whitespaces)",
      "}",
      "",
    ].join("\n");

    const syms = adapter.extractSymbols(code, "src/AuthService.swift");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);

    expect(qualified).toContain("class:AuthService");
    expect(qualified).toContain("method:AuthService.verifyToken");
    expect(qualified).toContain("method:AuthService.makeDefault");
    expect(qualified).toContain("class:TokenPair");
    expect(qualified).toContain("method:TokenPair.refresh");
    expect(qualified).toContain("class:SessionStore");
    expect(qualified).toContain("method:SessionStore.reset");
    expect(qualified).toContain("class:Role");
    expect(qualified).toContain("method:Role.label");
    expect(qualified).toContain("interface:TokenVerifier");
    expect(qualified).toContain("method:TokenVerifier.check");
    expect(qualified).toContain("method:AuthService.auditLog");
    expect(qualified).toContain("function:sanitizeInput");
    expect(qualified).not.toContain("class:extension");
    expect(syms.some((s) => s.qualifiedName === "AuthService")).toBe(true);
    expect(qualified.filter((q) => q === "class:AuthService")).toHaveLength(1);

    expect(qualified).not.toContain("function:fakeCommentedOut");
    expect(qualified).not.toContain("class:FakeInBlockComment");
    expect(qualified).not.toContain("method:FakeInBlockComment.ghostMethod");
    expect(qualified).not.toContain("method:AuthService.init");
  });

  it("skips nested block comments and string literals while tracking braces", () => {
    const code = [
      "struct Parser {",
      '    let template = "class NotARealClass { func nope() {} }"',
      '    let escaped = "a \\"quoted\\" brace }"',
      "    /* outer /* nested class Hidden { func hidden() {} } */ still comment } */",
      "    func parse() -> String {",
      '        let multi = """',
      "        func notAFunction() {",
      "            class AlsoNotReal {",
      '        """',
      '        let interpolated = "value: \\(template.count)"',
      "        return multi + interpolated",
      "    }",
      "}",
      "func after() {}",
      "",
    ].join("\n");

    const syms = adapter.extractSymbols(code, "Sources/Parser.swift");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);

    expect(qualified).toEqual([
      "class:Parser",
      "method:Parser.parse",
      "function:after",
    ]);
  });

  it("handles same-line opening braces and empty input safely", () => {
    expect(adapter.extractSymbols("", "empty.swift")).toEqual([]);

    const syms = adapter.extractSymbols(
      "class Quick {\n  func run() {}\n}\nfunc after() {}\n",
      "Quick.swift",
    );
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);
    expect(qualified).toEqual([
      "class:Quick",
      "method:Quick.run",
      "function:after",
    ]);
  });

  it("supports backticked function names and skips directives and plain properties", () => {
    const code = [
      "#if DEBUG",
      "var computed: Int { 1 }",
      "func `default`() -> Int { 1 }",
      "#endif",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/Keywords.swift");
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "function:default",
    ]);
  });

  it("handles string interpolation with nested quotes and comment-like text", () => {
    const code = [
      "func logPath(_ suffix: String?) -> String {",
      '    let log = "path \\(suffix ?? "/*")"',
      "    return log",
      "}",
      "func after() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/Log.swift");
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "function:logPath",
      "function:after",
    ]);
  });

  it("matches the hash delimiters of raw string literals", () => {
    const code = [
      'let sql = #"""',
      '""" text',
      "func notAFunction() {}",
      '"""#',
      "func real() {}",
      'let pattern = #"func alsoNotReal() {}"#',
      "func after() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/SQL.swift");
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "function:real",
      "function:after",
    ]);
  });

  it("closes type scopes that open and close on the same line", () => {
    const code = [
      "class Outer {",
      "    struct Marker {}",
      "    func check() {}",
      "    func other() { Marker() }",
      "}",
      "struct Pair {",
      "    func first() {}",
      "    func second() {}",
      "}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/Outer.swift");
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "class:Outer",
      "class:Marker",
      "method:Outer.check",
      "method:Outer.other",
      "class:Pair",
      "method:Pair.first",
      "method:Pair.second",
    ]);
  });

  it("keeps dot-separated targets of qualified extensions", () => {
    const code = [
      "extension Outer.Inner {",
      "    func check() {}",
      "}",
      "func outer() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/Outer+Inner.swift");
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "method:Outer.Inner.check",
      "function:outer",
    ]);
  });

  it("does not end multiline strings at escaped triple quotes", () => {
    const code = [
      "func real() {}",
      'let plain = """',
      '\\""" text',
      "func notAFunction() {}",
      '"""',
      'let raw = #"""',
      '\\#""" text',
      "func alsoNotAFunction() {}",
      '"""#',
      "func after() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/Multiline.swift");
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "function:real",
      "function:after",
    ]);
  });

  it("skips extended regex literals before comment and brace handling", () => {
    const code = [
      "let pattern = #/[/*]/#",
      "func real() {}",
      "let nested = ##/a/#/b/##",
      "struct Box {",
      "    func open() {}",
      "}",
      "func after() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/Regex.swift");
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "function:real",
      "class:Box",
      "method:Box.open",
      "function:after",
    ]);
  });

  it("disambiguates class methods with dynamic and nonisolated modifiers", () => {
    const code = [
      "class Service {",
      "    class dynamic func check() {}",
      "    class nonisolated func verify() {}",
      "}",
      "func after() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/Service.swift");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);
    expect(qualified).toContain("class:Service");
    expect(qualified).toContain("method:Service.check");
    expect(qualified).toContain("method:Service.verify");
    expect(qualified).not.toContain("class:dynamic");
    expect(qualified).not.toContain("class:nonisolated");
    expect(qualified).toContain("function:after");
  });

  it("recognizes backticked type and extension names", () => {
    const code = [
      "struct `default` {",
      "    func check() {}",
      "}",
      "extension Outer.`default` {",
      "    func run() {}",
      "}",
      "func after() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/KeywordTypes.swift");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);
    expect(qualified).toContain("class:default");
    expect(qualified).toContain("method:default.check");
    expect(qualified).toContain("method:Outer.default.run");
    expect(qualified).toContain("function:after");
  });

  it("accepts borrowing and consuming method modifiers", () => {
    const code = [
      "struct Parser {",
      "    borrowing func check() {}",
      "    consuming func run() {}",
      "}",
      "func after() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/Ownership.swift");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);
    expect(qualified).toEqual([
      "class:Parser",
      "method:Parser.check",
      "method:Parser.run",
      "function:after",
    ]);
  });

  it("skips regex comments before tracking character classes", () => {
    const code = [
      "let pattern = #/abc(?# [note )/#",
      "func real() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/RegexComment.swift");
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "function:real",
    ]);
  });

  it("persists interpolation state across multiline strings", () => {
    const code = [
      "func real() {}",
      'let text = """',
      "  value \\(",
      '    """',
      "    func fabricated() {}",
      '    """',
      "  )",
      '"""',
      "func after() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(
      code,
      "Sources/MultilineInterpolation.swift",
    );
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "function:real",
      "function:after",
    ]);
  });

  it("tracks nested block comments inside interpolations", () => {
    const code = [
      "func real() {}",
      'let log = "\\( /* outer /* inner */ ) */ "/*" )"',
      "funcafter_fake_marker()",
      "func after() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/NestedComment.swift");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);
    expect(qualified).toContain("function:real");
    expect(qualified).toContain("function:after");
    expect(qualified).not.toContain("function:funcafter_fake_marker");
  });

  it("recognizes bare-slash regex literals before scanning comments", () => {
    const code = ["let pattern = /[\\/*]/", "func real() {}", ""].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/BareRegex.swift");
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "function:real",
    ]);
  });

  it("keeps local functions out of the enclosing type member namespace", () => {
    const code = [
      "class Service {",
      "    func run() {",
      "        func check() {}",
      "    }",
      "}",
      "func after() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/LocalFunction.swift");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);
    expect(qualified).toContain("class:Service");
    expect(qualified).toContain("method:Service.run");
    expect(qualified).toContain("function:after");
    expect(qualified).not.toContain("method:Service.check");
  });

  it("parses member declarations that share a line with their type", () => {
    const code = [
      "struct Parser { func check() {} }",
      "func after() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/SameLineMember.swift");
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "class:Parser",
      "method:Parser.check",
      "function:after",
    ]);
  });

  it("recognizes regex comment groups only outside character classes", () => {
    const code = ["let pattern = #/[(?#]/#", "func real() {}", ""].join("\n");
    const syms = adapter.extractSymbols(
      code,
      "Sources/RegexClassComment.swift",
    );
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "function:real",
    ]);
  });

  it("skips line comments in multiline extended regex literals", () => {
    const code = [
      "let pattern = #/",
      "a # comment with [",
      "b",
      "/#",
      "func real() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/MultilineRegex.swift");
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "function:real",
    ]);
  });

  it("preserves physical newlines when skipping string escapes", () => {
    const code = [
      'let text = """',
      "line \\",
      "continued",
      '"""',
      "func real() {}",
      "",
    ].join("\n");
    const syms = adapter.extractSymbols(code, "Sources/EscapedNewline.swift");
    expect(syms.map((s) => `${s.kind}:${s.qualifiedName}`)).toEqual([
      "function:real",
    ]);
    expect(syms[0]?.startLine).toBe(5);
  });
});
