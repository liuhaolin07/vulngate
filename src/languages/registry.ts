import path from "node:path";
import type { LanguageAdapter } from "../types.js";
import { CLanguageAdapter } from "./c-cpp.js";
import { CSharpAdapter } from "./csharp.js";
import { GoAdapter } from "./go.js";
import { JavaAdapter } from "./java.js";
import { KotlinAdapter } from "./kotlin.js";
import { PhpAdapter } from "./php.js";
import { PythonAdapter } from "./python.js";
import { RubyAdapter } from "./ruby.js";
import { RustAdapter } from "./rust.js";
import { ScalaAdapter } from "./scala.js";
import { ShellAdapter } from "./shell.js";
import { SolidityAdapter } from "./solidity.js";
import { SwiftAdapter } from "./swift.js";
import { TerraformAdapter } from "./terraform.js";
import { TypeScriptJavaScriptAdapter } from "./ts-js.js";

export class LanguageRegistry {
  private readonly adapters: LanguageAdapter[] = [];

  register(adapter: LanguageAdapter): void {
    this.adapters.push(adapter);
  }

  resolve(filePath: string): LanguageAdapter | undefined {
    const ext = path.extname(filePath).toLowerCase();
    return this.adapters.find((a) => a.extensions.includes(ext));
  }

  list(): readonly LanguageAdapter[] {
    return this.adapters;
  }
}

export function createDefaultLanguageRegistry(): LanguageRegistry {
  const reg = new LanguageRegistry();
  reg.register(new TypeScriptJavaScriptAdapter());
  reg.register(new PythonAdapter());
  reg.register(new GoAdapter());
  reg.register(new RustAdapter());
  reg.register(new JavaAdapter());
  reg.register(new CLanguageAdapter());
  reg.register(new PhpAdapter());
  reg.register(new RubyAdapter());
  reg.register(new CSharpAdapter());
  reg.register(new SwiftAdapter());
  reg.register(new KotlinAdapter());
  reg.register(new ShellAdapter());
  reg.register(new ScalaAdapter());
  reg.register(new TerraformAdapter());
  reg.register(new SolidityAdapter());
  return reg;
}
