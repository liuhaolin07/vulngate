import { describe, expect, it } from "vitest";
import { CLanguageAdapter } from "../src/languages/c-cpp.js";

describe("CLanguageAdapter (.c, .h, .cpp, .hpp)", () => {
  it("extracts curl/OpenSSL-style C functions, typedef structs, and macros while skipping comments", () => {
    const src = `
/*
 * static int fake_comment_fn(int x) { return x; }
 */
#define SAFE_MIN(a, b) ((a) < (b) ? (a) : (b))

typedef struct {
    char *host;
    int port;
} conn_config_t;

static int parse_url_authority(const char *url, char *out_buf) {
    if (url == NULL) {
        return -1;
    }
    return 0;
}
`;
    const syms = new CLanguageAdapter().extractSymbols(src, "lib/url.c");
    const names = syms.map((s) => s.qualifiedName);
    expect(names).toContain("SAFE_MIN");
    expect(names).toContain("conn_config_t");
    expect(names).toContain("parse_url_authority");
    expect(names).not.toContain("fake_comment_fn");
    expect(names).not.toContain("if");
  });

  it("extracts header prototypes and ignores strings containing braces", () => {
    const hdr = `
int tls_verify_peer(const char *cert_pem, size_t len);
static inline const char *get_banner(void) { return "hello { world }"; }
`;
    const syms = new CLanguageAdapter().extractSymbols(hdr, "include/tls.h").map((s) => s.qualifiedName);
    expect(syms).toContain("tls_verify_peer");
    expect(syms).toContain("get_banner");
  });

  it("extracts C++ classes, inline methods, and out-of-line Class::method definitions", () => {
    const cpp = `
class PacketParser {
public:
    bool validateHeader(const uint8_t *buf, size_t n) {
        return n > 4;
    }
};

void PacketParser::resetState(void) {
    if (true) {
        return;
    }
}
`;
    const syms = new CLanguageAdapter().extractSymbols(cpp, "src/packet.cpp").map((s) => s.qualifiedName);
    expect(syms).toContain("PacketParser");
    expect(syms).toContain("PacketParser.validateHeader");
    expect(syms).toContain("PacketParser.resetState");
  });
});
