import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCmp } from "../src/cmp.ts";
import { ConsentBanner, useConsent } from "../src/react.tsx";
import { reset } from "./helpers.ts";

function Scope({ cmp }: { cmp: ReturnType<typeof createCmp> }) {
  const consent = useConsent(cmp);
  return <output data-testid="scope">{consent?.state.consentScope}</output>;
}

describe("React bindings", () => {
  beforeEach(reset);
  afterEach(reset);

  it("<ConsentBanner/> renders the dialog and useConsent() follows changes", () => {
    const cmp = createCmp({ region: "DE" });
    const { unmount } = render(<><ConsentBanner cmp={cmp} text={{ title: "Privacy at Example" }} /><Scope cmp={cmp} /></>);
    expect(screen.getByRole("dialog", { name: "Privacy at Example" })).toBeTruthy();
    expect(screen.getByTestId("scope").textContent).toBe("unknown");
    act(() => { screen.getByRole("button", { name: "Accept all" }).click(); });
    expect(screen.getByTestId("scope").textContent).toBe("marketing");
    unmount();
    expect(document.querySelector("[data-archway-cmp]")).toBeNull();
  });

  it("useConsent() is null without a CMP instance", () => {
    function Probe() { return <span data-testid="p">{useConsent() === null ? "none" : "some"}</span>; }
    render(<Probe />);
    expect(screen.getByTestId("p").textContent).toBe("none");
  });
});
