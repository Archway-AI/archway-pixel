import { describe, expect, it } from "vitest";
import { googleConsent, shopifyConsent } from "../src/adapters.ts";
import { selectRegionalPolicy } from "../src/regions.ts";

describe("ported entries", () => {
  it("re-export #395's adapters and regional policies unchanged", () => {
    expect(googleConsent({ analytics: true })).toEqual({ analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    expect(shopifyConsent({ marketing: true })).toEqual({ analytics: false, marketing: true, preferences: false, sale_of_data: false });
    expect(selectRegionalPolicy({ country: "DE" }).id).toBe("eea");
  });
});
