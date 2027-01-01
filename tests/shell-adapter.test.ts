import { describe, expect, it } from "vitest";
import { ShellAdapter } from "../src/languages/shell.js";

describe("ShellAdapter", () => {
  const adapter = new ShellAdapter();

  it("extracts the three function forms and skips comments and heredoc bodies", () => {
    const script = `#!/usr/bin/env bash
# function commented_out {
set -euo pipefail

function deploy {
  echo "deploying"
}

function rollback() {
  echo "rolling back"
}

cleanup() {
  rm -rf "$tmp"
}

cat <<-'SQL' > /tmp/q.sql
  function not_a_function {
    select 1;
  }
SQL

cat <<EOF
nested() {
  echo "data"
}
EOF

# cleanup() {
# }

install() { echo "install"; }
`;
    const names = adapter.extractSymbols(script, "scripts/install.sh").map((s) => s.name);
    expect(names).toEqual(["deploy", "rollback", "cleanup", "install"]);
  });

  it("reports the kind, path and line of a function", () => {
    const symbols = adapter.extractSymbols("#!/bin/sh\nstart() {\n  :\n}\n", "bin/start.sh");
    expect(symbols).toEqual([
      {
        name: "start",
        qualifiedName: "start",
        kind: "function",
        filePath: "bin/start.sh",
        startLine: 2,
        endLine: 2,
      },
    ]);
  });

  it("covers .bash files, ignores calls, and stays safe on empty input", () => {
    expect(adapter.extensions).toEqual([".sh", ".bash"]);
    expect(adapter.extractSymbols("", "empty.sh")).toEqual([]);
    expect(adapter.extractSymbols("ls()\nfoo a b\n", "x.bash")).toEqual([]);
  });
});
