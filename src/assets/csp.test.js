import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

const vercelConfig = JSON.parse(
  readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"),
);

/** The Content-Security-Policy string applied to every document response. */
function contentSecurityPolicy() {
  const catchAll = vercelConfig.headers.find((rule) => rule.source === "/(.*)");
  const csp = catchAll?.headers.find((h) => h.key === "Content-Security-Policy");
  return csp?.value ?? "";
}

/** Parse a CSP string into { directive: [sources] }. */
function parseCsp(csp) {
  return Object.fromEntries(
    csp
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [directive, ...sources] = part.split(/\s+/);
        return [directive, sources];
      }),
  );
}

describe("Content-Security-Policy", () => {
  it("allows same-origin blob workers (hls.js transmuxer)", () => {
    const directives = parseCsp(contentSecurityPolicy());
    // worker-src must be set explicitly — otherwise it falls back to
    // script-src 'self', which blocks the blob: workers these libraries spawn.
    expect(directives["worker-src"]).toBeDefined();
    expect(directives["worker-src"]).toContain("'self'");
    expect(directives["worker-src"]).toContain("blob:");
  });

  it("allows blob: media so hls.js can attach its MediaSource to <video>", () => {
    const directives = parseCsp(contentSecurityPolicy());
    expect(directives["media-src"]).toContain("blob:");
  });

  it("does not allow plaintext http: or ws: from the https site", () => {
    const directives = parseCsp(contentSecurityPolicy());
    for (const directive of ["img-src", "media-src", "connect-src"]) {
      expect(directives[directive]).not.toContain("http:");
      expect(directives[directive]).not.toContain("ws:");
    }
  });

  it("serves fonts from the app itself, with no Google Fonts origins left", () => {
    const csp = contentSecurityPolicy();
    const directives = parseCsp(csp);
    expect(csp).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(directives["style-src"]).toEqual(["'self'", "'unsafe-inline'"]);
    // data: covers the tiny font subsets Vite inlines below assetsInlineLimit
    expect(directives["font-src"]).toEqual(["'self'", "data:"]);
  });

  it("keeps script-src locked to same-origin (no blob: escape hatch there)", () => {
    const directives = parseCsp(contentSecurityPolicy());
    expect(directives["script-src"]).toEqual(["'self'"]);
  });
});
