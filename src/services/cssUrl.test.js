import { describe, expect, it } from "vite-plus/test";
import { cssUrl } from "./cssUrl.js";

describe("cssUrl", () => {
  it("quotes a plain URL", () => {
    expect(cssUrl("/api/camera_proxy/camera.front?token=abc")).toBe(
      'url("/api/camera_proxy/camera.front?token=abc")',
    );
  });

  it("leaves spaces and parentheses inside the quotes", () => {
    expect(cssUrl("/img/a b (1).jpg")).toBe('url("/img/a b (1).jpg")');
  });

  it("escapes quotes and backslashes so the string can't be closed early", () => {
    expect(cssUrl('a"b\\c')).toBe('url("a\\"b\\\\c")');
  });

  it("hex-escapes newline, carriage return and form feed", () => {
    expect(cssUrl("a\nb\rc\fd")).toBe('url("a\\a b\\d c\\c d")');
  });

  it("stringifies non-string input", () => {
    expect(cssUrl(42)).toBe('url("42")');
  });
});
