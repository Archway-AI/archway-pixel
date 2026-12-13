// Shared types for the CMP core. Category names follow Shopify's Customer Privacy API (docs/compat.md section 4).
export type Category = "analytics" | "marketing" | "preferences" | "saleOfData";
export type Categories = Record<Category, boolean>;
export const CATEGORIES: readonly Category[] = Object.freeze(["analytics", "marketing", "preferences", "saleOfData"] as const);
export type ConsentModel = "opt-in" | "opt-out";
export type ConsentAction = "accept_all" | "reject_all" | "custom" | "withdraw" | "load" | "gpc";
export type ConsentScope = "marketing" | "analytics" | "unknown" | "denied";
/** Where the current answer came from: rule defaults, the consent cookie, the banner, or a `setTrackingConsent` call. */
export type ConsentSource = "default" | "cookie" | "banner" | "api";
/** ISO 3166-1 alpha-2 country, plus an optional subdivision code without the country prefix (`{ country: "US", province: "CA" }`). */
export type Region = { country: string; province?: string };

export const NONE: Categories = Object.freeze({ analytics: false, marketing: false, preferences: false, saleOfData: false });
export const ALL: Categories = Object.freeze({ analytics: true, marketing: true, preferences: true, saleOfData: true });
