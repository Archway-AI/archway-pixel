import { beforeEach, describe, expect, it } from "vitest";
import { makeFbc, parseClickIds, withMetaCookies } from "../src/clickids.ts";

beforeEach(() => document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0]!.trim()}=; Max-Age=0; Path=/`; }));

describe("parseClickIds", () => {
  it("reads every documented click id parameter", () => {
    const ids = parseClickIds("?gclid=g1&gbraid=gb&wbraid=wb&fbclid=fb&ttclid=tt&epik=ep&ScCid=sc&sclid=scl&msclkid=ms&twclid=tw&rdt_cid=rd&_kx=k1&aleid=al&alart=ar&utm_source=x");
    expect(ids).toEqual({ gclid: "g1", gbraid: "gb", wbraid: "wb", fbclid: "fb", ttclid: "tt", epik: "ep", sccid: "sc", sclid: "scl", msclkid: "ms", twclid: "tw", rdt_cid: "rd", kx: "k1", aleid: "al", alart: "ar" });
  });
  it("ignores empty values and other parameters", () => {
    expect(parseClickIds("?gclid=&utm_source=x")).toEqual({});
  });
});

describe("Meta cookies", () => {
  it("builds _fbc as fb.1.<ms>.<fbclid> and writes it with a made _fbp when persisting", () => {
    const ids = withMetaCookies(document, { fbclid: "AbC" }, 1_700_000_000_000, true);
    expect(ids.fbc).toBe(makeFbc("AbC", 1_700_000_000_000));
    expect(ids.fbc).toBe("fb.1.1700000000000.AbC");
    expect(ids.fbp).toMatch(/^fb\.1\.1700000000000\.\d{10}$/);
    expect(document.cookie).toContain("_fbc=fb.1.1700000000000.AbC");
    expect(document.cookie).toContain("_fbp=");
  });
  it("keeps an existing _fbp and an _fbc for the same fbclid; a new fbclid replaces the _fbc", () => {
    document.cookie = "_fbp=fb.1.1.1111111111; Path=/";
    document.cookie = "_fbc=fb.1.5.AbC; Path=/";
    expect(withMetaCookies(document, { fbclid: "AbC" }, 9, true)).toMatchObject({ fbp: "fb.1.1.1111111111", fbc: "fb.1.5.AbC" });
    expect(withMetaCookies(document, { fbclid: "New" }, 9, true).fbc).toBe("fb.1.9.New");
  });
  it("writes nothing when not persisting", () => {
    withMetaCookies(document, { fbclid: "x" }, 1, false);
    expect(document.cookie).toBe("");
  });
});
