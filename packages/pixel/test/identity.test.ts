import { beforeEach, describe, expect, it } from "vitest";
import { createIdentity, CID_COOKIE } from "../src/identity.ts";

const clearCookies = () => document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0]!.trim()}=; Max-Age=0; Path=/`; });
let t = 1_000_000;
let n = 0;
const make = () => createIdentity({ doc: document, now: () => t, sessionMs: 30 * 60_000, newId: () => `id-${++n}` });

beforeEach(() => { n = 0; clearCookies(); localStorage.clear(); t = 1_000_000; });

describe("client id", () => {
  it("reads a server-set _archway_cid cookie and never overwrites it", () => {
    document.cookie = `${CID_COOKIE}=server-cid; Path=/`;
    const id = make();
    expect(id.clientId).toBe("server-cid");
    expect(id.clientIdSource).toBe("cookie");
    id.persist(false);
    expect(document.cookie).toContain(`${CID_COOKIE}=server-cid`);
    expect(id.clientId).toBe("server-cid");
  });

  it("makes its own id, held in memory only, and writes the cookie only on persist", () => {
    const id = make();
    expect(id.clientId).toBe("id-1");
    expect(id.clientIdSource).toBe("memory");
    expect(document.cookie).not.toContain(CID_COOKIE);
    id.persist(false);
    expect(document.cookie).toContain(`${CID_COOKIE}=id-1`);
    expect(id.clientIdSource).toBe("created");
  });

  it("adopts a cookie the server sets after the pixel started, when it persists", () => {
    const id = make();
    document.cookie = `${CID_COOKIE}=late-server; Path=/`;
    id.persist(false);
    expect(id.clientId).toBe("late-server");
  });
});

describe("session", () => {
  it("lasts across a page load within 30 minutes and ends after 30 minutes of quiet", () => {
    const a = make();
    a.persist(false);
    const sid = a.session.id;
    t += 10 * 60_000;
    const b = make();
    b.persist(false);
    expect(b.session.id).toBe(sid);
    t += 31 * 60_000;
    expect(b.touch()).toBe(true);
    expect(b.session.id).not.toBe(sid);
  });

  it("numbers events from 1 and keeps counting on the next page of the same session (review L1)", () => {
    const a = make();
    a.persist(false);
    expect([a.nextSequence(), a.nextSequence(), a.nextSequence()]).toEqual([1, 2, 3]);
    t += 60_000;
    const b = make();
    b.persist(false);
    expect(b.session.id).toBe(a.session.id);
    expect(b.nextSequence()).toBe(4);
  });

  it("an event numbered before the stored session was adopted does not share its number with a later one", () => {
    const a = make();
    a.persist(false);
    a.nextSequence(); a.nextSequence(); a.nextSequence();
    t += 60_000;
    const b = make(); // a new page, consent not yet known: nothing is stored or read
    expect(b.nextSequence()).toBe(1);
    expect(b.nextSequence()).toBe(2);
    b.persist(false); // consent arrives: the stored session (seq 3) is adopted, and the page's two numbers come after it (events move to 4 and 5)
    expect(b.session.id).toBe(a.session.id);
    expect(b.nextSequence()).toBe(6);
  });

  it("keeps click ids in storage only when marketing is allowed, and a newer value of an id replaces the older one", () => {
    const id = make();
    id.capture({ clickIds: { gclid: "first" }, campaign: {} });
    id.capture({ clickIds: { gclid: "second", ttclid: "tt" }, campaign: {} });
    expect(id.session.clickIds).toEqual({ gclid: "second", ttclid: "tt" });
    id.persist(false);
    expect(localStorage.getItem("archway_session")).not.toContain("second");
    expect(id.session.clickIds).toEqual({}); // a denied answer keeps no click ids, in memory either
    id.persist(true);
    id.capture({ clickIds: { gclid: "second" }, campaign: {} }); // the URL is read again once marketing is allowed
    expect(localStorage.getItem("archway_session")).toContain("second");
  });
});
