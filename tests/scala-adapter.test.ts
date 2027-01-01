import { describe, expect, it } from "vitest";
import { ScalaAdapter } from "../src/languages/scala.js";
import { createDefaultLanguageRegistry } from "../src/languages/registry.js";

describe("ScalaAdapter", () => {
  const adapter = new ScalaAdapter();
  const summary = (content: string, file = "src/Main.scala") =>
    adapter.extractSymbols(content, file).map((s) => [s.qualifiedName, s.kind, s.startLine, s.endLine]);

  it("extracts classes, case classes, objects, traits, enums and defs with brace-depth qualified names", () => {
    const scala = [
      "package com.example", // 1
      "", // 2
      "trait Repo {", // 3
      "  def find(id: Long): Option[User]", // 4
      "}", // 5
      "", // 6
      "case class User(id: Long, name: String)", // 7
      "", // 8
      "sealed abstract class Shape(val sides: Int) {", // 9
      "  def area: Double", // 10
      "}", // 11
      "", // 12
      "object Service extends Repo {", // 13
      "  def find(id: Long): Option[User] = {", // 14
      "    val helper = () => { id }", // 15
      "    def local(x: Int) = x", // 16
      "    None", // 17
      "  }", // 18
      "  def run(a: Int, b: String)(implicit c: Ctx): Unit = println(a)", // 19
      "  class Inner {", // 20
      "    def go(): Unit = ()", // 21
      "  }", // 22
      "}", // 23
      "", // 24
      "enum Color { case Red, Green }", // 25
    ].join("\n");
    expect(summary(scala)).toEqual([
      ["Repo", "interface", 3, 5],
      ["Repo.find", "method", 4, 4],
      ["User", "class", 7, 7],
      ["Shape", "class", 9, 11],
      ["Shape.area", "method", 10, 10],
      ["Service", "class", 13, 23],
      ["Service.find", "method", 14, 18],
      ["Service.run", "method", 19, 19],
      ["Service.Inner", "class", 20, 22],
      ["Service.Inner.go", "method", 21, 21],
      ["Color", "type", 25, 25],
    ]);
    const symbols = adapter.extractSymbols(scala, "src/Main.scala");
    expect(symbols.find((s) => s.qualifiedName === "Service.run")).toMatchObject({ name: "run", paramCount: 2 });
    expect(symbols.find((s) => s.qualifiedName === "Service.find")).toMatchObject({ paramCount: 1 });
    expect(symbols.find((s) => s.qualifiedName === "Repo.find")?.filePath).toBe("src/Main.scala");
  });

  it("handles multi-line headers, modifiers, package blocks, top-level defs and .sc scripts", () => {
    const scala = [
      "package app {", // 1
      "  private[app] final class Config(", // 2
      "    val host: String,", // 3
      "    val port: Int", // 4
      "  ) extends Base", // 5
      "    with Serializable {", // 6
      "    override def toString: String = host", // 7
      "  }", // 8
      "}", // 9
      "def main(args: Array[String]): Unit =", // 10
      "  println(args)", // 11
    ].join("\n");
    expect(summary(scala, "script.sc")).toEqual([
      ["Config", "class", 2, 8],
      ["Config.toString", "method", 7, 7],
      ["main", "function", 10, 11],
    ]);
  });

  it("skips comments, strings, triple-quoted strings, char literals and braces inside them", () => {
    const scala = [
      "// class Commented {",
      "/* nested /* class Deep { */ still comment",
      "class InBlock { */",
      "class Real {", // 4
      '  val s = "}{ def fake() = {"',
      '  val t = """',
      "    def inTriple() = {",
      '  """',
      "  val c = '{'",
      "  // def ghost(): Unit = {}",
      "  def real(): Unit = {}", // 11
      "}", // 12
      "object After", // 13
    ].join("\n");
    expect(summary(scala)).toEqual([
      ["Real", "class", 4, 12],
      ["Real.real", "method", 11, 11],
      ["After", "class", 13, 13],
    ]);
  });

  it("is registered for .scala and .sc files and safe on empty or truncated input", () => {
    const registry = createDefaultLanguageRegistry();
    expect(registry.resolve("src/Main.scala")?.name).toBe("scala");
    expect(registry.resolve("build.sc")?.name).toBe("scala");
    expect(adapter.extractSymbols("", "a.scala")).toEqual([]);
    expect(adapter.extractSymbols("class A {\n  def f(): Unit = {\n", "a.scala")).toMatchObject([
      { qualifiedName: "A", startLine: 1, endLine: 3 },
      { qualifiedName: "A.f", startLine: 2, endLine: 3 },
    ]);
  });
});
