import path from "node:path";
import type { LockfileAdapter } from "../types.js";
import { CargoGoModLockfileAdapter } from "./cargo-gomod.js";
import { ComposerLockfileAdapter } from "./composer.js";
import { DartLockfileAdapter } from "./dart.js";
import { ElixirLockfileAdapter } from "./elixir.js";
import { DenoLockfileAdapter } from "./deno.js";
import { JvmLockfileAdapter } from "./maven-gradle.js";
import { NugetLockfileAdapter } from "./nuget.js";
import { CppLockfileAdapter } from "./cpp.js";
import { NpmLockfileAdapter } from "./npm.js";
import { PythonLockfileAdapter } from "./python.js";
import { RubyLockfileAdapter } from "./ruby.js";
import { TerraformLockfileAdapter } from "./terraform.js";
import { YarnLockfileAdapter } from "./yarn.js";

export class LockfileRegistry {
  private readonly adapters: LockfileAdapter[] = [];

  register(adapter: LockfileAdapter): void {
    this.adapters.push(adapter);
  }

  resolve(filePath: string): LockfileAdapter | undefined {
    const base = path.basename(filePath).toLowerCase();
    return this.adapters.find((a) => a.filenames.some((f) => f.toLowerCase() === base));
  }

  list(): readonly LockfileAdapter[] {
    return this.adapters;
  }
}

export function createDefaultLockfileRegistry(): LockfileRegistry {
  const reg = new LockfileRegistry();
  reg.register(new NpmLockfileAdapter());
  reg.register(new PythonLockfileAdapter());
  reg.register(new CargoGoModLockfileAdapter());
  reg.register(new JvmLockfileAdapter());
  reg.register(new ComposerLockfileAdapter());
  reg.register(new RubyLockfileAdapter());
  reg.register(new YarnLockfileAdapter());
  reg.register(new DartLockfileAdapter());
  reg.register(new ElixirLockfileAdapter());
  reg.register(new DenoLockfileAdapter());
  reg.register(new NugetLockfileAdapter());
  reg.register(new CppLockfileAdapter());
  reg.register(new TerraformLockfileAdapter());
  return reg;
}
