import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCmp } from "../src/cmp.ts";
import { tcfInstaller } from "../src/tcf.ts";
import { reset, w } from "./helpers.ts";

describe("__tcfapi / __gpp publishing", () => {
  beforeEach(reset);
  afterEach(reset);

  it("installs nothing by default, even with installers supplied", () => {
    const install = vi.fn();
    createCmp({ region: "DE", tcf: { install }, gpp: { install } });
    expect(install).not.toHaveBeenCalled();
    expect(w.__tcfapi).toBeUndefined();
    expect(w.__gpp).toBeUndefined();
  });

  it("with a flag on but no installer, installs nothing and reports it", () => {
    const onError = vi.fn();
    createCmp({ region: "DE", publish: { tcf: true, gpp: true }, onError });
    expect(w.__tcfapi).toBeUndefined();
    expect(w.__gpp).toBeUndefined();
    expect(onError.mock.calls.map((c) => c[1])).toEqual(["publish", "publish"]);
  });

  it("runs the installer for an enabled flag, and a throwing installer cannot break the CMP", () => {
    const gpp = vi.fn(({ getState }) => { w.__gpp = () => getState().consentScope; });
    const onError = vi.fn();
    const cmp = createCmp({ region: "US-CA", publish: { gpp: true, tcf: true }, gpp: { install: gpp }, tcf: { install: () => { throw new Error("no CMP id"); } }, onError });
    expect(gpp).toHaveBeenCalledTimes(1);
    expect((w.__gpp as () => string)()).toBe("marketing");
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "no CMP id" }), "publish tcf");
    cmp.rejectAll();
    expect(cmp.getState().consentScope).toBe("denied");
  });

  it("the ported TCF installer refuses without an IAB enrollment and leaves __tcfapi absent", async () => {
    const onError = vi.fn();
    createCmp({ region: "DE", publish: { tcf: true }, tcf: { install: tcfInstaller({ read: () => null, commit: () => null }) }, onError });
    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
    expect(String(onError.mock.calls[0]![0])).toMatch(/enrollment/);
    expect(w.__tcfapi).toBeUndefined();
  });
});
