import ts from "typescript";
import type { LanguageAdapter, SymbolInfo } from "../types.js";

function scriptKindFor(filePath: string): ts.ScriptKind {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (lower.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (lower.endsWith(".ts") || lower.endsWith(".mts") || lower.endsWith(".cts")) {
    return ts.ScriptKind.TS;
  }
  return ts.ScriptKind.JS;
}

export class TypeScriptJavaScriptAdapter implements LanguageAdapter {
  readonly name = "typescript-javascript";
  readonly extensions = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"] as const;

  extractSymbols(content: string, relativePath: string): SymbolInfo[] {
    const sf = ts.createSourceFile(
      relativePath,
      content,
      ts.ScriptTarget.Latest,
      true,
      scriptKindFor(relativePath),
    );
    const out: SymbolInfo[] = [];

    const lineOf = (pos: number): number => sf.getLineAndCharacterOfPosition(pos).line + 1;

    const visit = (node: ts.Node, className?: string): void => {
      if (ts.isFunctionDeclaration(node) && node.name) {
        const name = node.name.text;
        out.push({
          name,
          qualifiedName: name,
          kind: "function",
          filePath: relativePath,
          startLine: lineOf(node.getStart(sf)),
          endLine: lineOf(node.getEnd()),
          paramCount: node.parameters.length,
        });
      } else if (ts.isClassDeclaration(node) && node.name) {
        const cname = node.name.text;
        out.push({
          name: cname,
          qualifiedName: cname,
          kind: "class",
          filePath: relativePath,
          startLine: lineOf(node.getStart(sf)),
          endLine: lineOf(node.getEnd()),
        });
        ts.forEachChild(node, (child) => visit(child, cname));
        return;
      } else if (ts.isInterfaceDeclaration(node)) {
        const name = node.name.text;
        out.push({
          name,
          qualifiedName: name,
          kind: "interface",
          filePath: relativePath,
          startLine: lineOf(node.getStart(sf)),
          endLine: lineOf(node.getEnd()),
        });
      } else if (ts.isTypeAliasDeclaration(node)) {
        const name = node.name.text;
        out.push({
          name,
          qualifiedName: name,
          kind: "type",
          filePath: relativePath,
          startLine: lineOf(node.getStart(sf)),
          endLine: lineOf(node.getEnd()),
        });
      } else if (ts.isEnumDeclaration(node)) {
        const name = node.name.text;
        out.push({
          name,
          qualifiedName: name,
          kind: "type",
          filePath: relativePath,
          startLine: lineOf(node.getStart(sf)),
          endLine: lineOf(node.getEnd()),
        });
      } else if (ts.isModuleDeclaration(node) && ts.isIdentifier(node.name)) {
        const name = node.name.text;
        out.push({
          name,
          qualifiedName: name,
          kind: "class",
          filePath: relativePath,
          startLine: lineOf(node.getStart(sf)),
          endLine: lineOf(node.getEnd()),
        });
      } else if (
        ts.isPropertyDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
      ) {
        const mname = node.name.text;
        out.push({
          name: mname,
          qualifiedName: className ? `${className}.${mname}` : mname,
          kind: "method",
          filePath: relativePath,
          startLine: lineOf(node.getStart(sf)),
          endLine: lineOf(node.getEnd()),
          paramCount: node.initializer.parameters.length,
        });
      } else if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left) &&
        (ts.isFunctionExpression(node.right) || ts.isArrowFunction(node.right))
      ) {
        // CommonJS / prototype / object-method assignments:
        // e.g. `res.location = function location(url) {}`, `exports.foo = () => {}`, `Foo.prototype.bar = function() {}`
        const propName = node.left.name.text;
        const ownerRaw = node.left.expression.getText(sf).trim();
        let owner = ownerRaw;
        if (ownerRaw === "module.exports" || ownerRaw === "exports") {
          owner = "exports";
        } else if (ownerRaw.endsWith(".prototype")) {
          owner = ownerRaw.slice(0, -".prototype".length);
        }
        const isSafeOwner = /^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(owner);
        out.push({
          name: propName,
          qualifiedName: isSafeOwner ? `${owner}.${propName}` : propName,
          kind: "method",
          filePath: relativePath,
          startLine: lineOf(node.getStart(sf)),
          endLine: lineOf(node.getEnd()),
          paramCount: node.right.parameters.length,
        });
      } else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
        const mname = node.name.text;
        out.push({
          name: mname,
          qualifiedName: className ? `${className}.${mname}` : mname,
          kind: "method",
          filePath: relativePath,
          startLine: lineOf(node.getStart(sf)),
          endLine: lineOf(node.getEnd()),
          paramCount: node.parameters.length,
        });
      } else if (ts.isVariableStatement(node)) {
        for (const decl of node.declarationList.declarations) {
          if (!ts.isIdentifier(decl.name)) continue;
          const name = decl.name.text;
          const init = decl.initializer;
          if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
            out.push({
              name,
              qualifiedName: name,
              kind: "function",
              filePath: relativePath,
              startLine: lineOf(decl.getStart(sf)),
              endLine: lineOf(decl.getEnd()),
              paramCount: init.parameters.length,
            });
          } else if (
            node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
          ) {
            out.push({
              name,
              qualifiedName: name,
              kind: "const",
              filePath: relativePath,
              startLine: lineOf(decl.getStart(sf)),
              endLine: lineOf(decl.getEnd()),
            });
          }
        }
      }

      ts.forEachChild(node, (child) => visit(child, className));
    };

    visit(sf);
    return out;
  }
}
