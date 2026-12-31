import { describe, expect, it } from "vitest";
import { RubyAdapter } from "../src/languages/ruby.js";

describe("RubyAdapter", () => {
  const adapter = new RubyAdapter();

  it("extracts nested modules, classes, class/instance methods, and top-level defs with balanced end tracking", () => {
    const code = `# def fake_commented_out
=begin
class FakeDocClass
  def ignored_method
  end
end
=end

module Security
  class TokenVerifier
    def self.verify_signature(payload)
      if payload.nil?
        return false
      end
      items.each do |item|
        next unless item.valid?
      end
      true
    end

    def expired?
      false
    end
  end
end

def top_level_helper(input)
  input.strip
end
`;
    const syms = adapter.extractSymbols(code, "lib/security/token_verifier.rb");
    const qualified = syms.map((s) => `${s.kind}:${s.qualifiedName}`);

    expect(qualified).toContain("class:Security");
    expect(qualified).toContain("class:Security.TokenVerifier");
    expect(qualified).toContain("method:Security.TokenVerifier.verify_signature");
    expect(qualified).toContain("method:Security.TokenVerifier.expired?");
    expect(qualified).toContain("function:top_level_helper");

    expect(qualified).not.toContain("function:fake_commented_out");
    expect(qualified).not.toContain("class:FakeDocClass");
    expect(qualified).not.toContain("method:FakeDocClass.ignored_method");
  });

  it("handles empty input and single-line defs safely", () => {
    expect(adapter.extractSymbols("", "empty.rb")).toEqual([]);
    const syms = adapter.extractSymbols("class Box\n  def ok?; true; end\n  def run; end\nend\n", "box.rb");
    expect(syms.map((s) => s.qualifiedName)).toEqual(["Box", "Box.ok?", "Box.run"]);
  });
});
