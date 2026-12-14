import { describe, it, expect } from "vitest";
import { beacon } from "../src/index";

describe("analytics beacon", () => {
  it("is off without a token", () => expect(beacon("")).toBe(""));
  it("loads Cloudflare's beacon with the token, but not on private edit paths", () => {
    const html = beacon("abc123");
    expect(html).toContain('{"token":"abc123"}');
    expect(html).toContain("static.cloudflareinsights.com/beacon.min.js");
    const guard = new RegExp(html.match(/if\(!\/(.*?)\/i\.test/)![1], "i");
    expect(guard.test("/m/abc/edit/secret")).toBe(true);
    expect(guard.test("/m/abc/EDIT/secret")).toBe(true);
    expect(guard.test("/m/abc")).toBe(false);
  });
});
