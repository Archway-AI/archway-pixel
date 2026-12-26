import { beforeEach, describe, expect, it } from "vitest";
import { makeFbc, parseCampaign, parseClickIds, withMetaCookies } from "../src/clickids.ts";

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

describe("parseCampaign", () => {
  it("does not carry click tokens inside campaign labels", () => {
    expect(parseCampaign("?utm_source=ig&utm_campaign=sale?fbclid=discard&utm_content=label%3Fgclid%3Ddiscard")).toEqual({ source: "ig" });
    expect(parseCampaign("?UTM_SOURCE=fb?ScCid=discard&utm_source=ig&UTM_CAMPAIGN=sale%253Ffbclid%253Ddiscard&UTM_CONTENT=buyer%40example.test")).toEqual({ source: "ig" });
  });
  it("preserves exact ad digits when fbclid starts with another question mark", () => {
    const id = "120200000000000013";
    for (const key of ["fbadid", "AD_ID", "tw_adid"]) {
      const search = `?UTM_SOURCE=ig&${key}=${id}?FBCLID=discard&utm_medium=paid`;
      expect(parseCampaign(search)).toEqual({ source: "ig", medium: "paid", ad_id: id });
      expect(parseClickIds(search)).toEqual({});
    }
    expect(parseCampaign(`?fbadid=invalid?fbclid=x&ad_id=${id}?token=private&tw_adid=123?fbclid=x&campaign_id=${id}?fbclid=x`)).toEqual({});
    expect(parseCampaign(`?ad_id=lower&fbadid={{ad.id}}&FBADID=${id}&fbadid=later`)).toEqual({ ad_id: id });
  });
  it("reads the ad ids with no utm parameter, taking the first valid of fbadid, ad_id and tw_adid", () => {
    expect(parseCampaign("?fbadid=a1&ad_id=a2&tw_adid=a3&adset_id=s_1&campaign_id=c-1&placement=feed&utm_id=u1")).toEqual({ ad_id: "a1", adset_id: "s_1", campaign_id: "c-1", placement: "feed", utm_id: "u1" });
    expect(parseCampaign("?tw_adid=t9")).toEqual({ ad_id: "t9" });
  });
  it("drops an unfilled macro or a bad id and falls through to the next ad id parameter", () => {
    expect(parseCampaign("?fbadid=%7B%7Bad.id%7D%7D&ad_id=real7&adset_id={{adset.id}}&placement=" + "x".repeat(65))).toEqual({ ad_id: "real7" });
    expect(parseCampaign("?ad_id=has space&utm_source=x")).toEqual({ source: "x" });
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
