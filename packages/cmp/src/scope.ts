// The four-value consent_scope contract (docs/event-spec.md "Consent block").
import type { Categories, ConsentScope } from "./types.ts";

/** The slice of a consent snapshot the scope needs. Matches the pixel's `ConsentSnapshot`. */
export type ScopeInput = { decided: boolean; categories: Partial<Categories>; gpc?: boolean } | null | undefined;

/**
 * - no answer yet → `unknown`
 * - analytics not allowed → `denied` (this includes marketing without analytics, ticket decision 7)
 * - analytics allowed, but marketing not, or GPC on, or a sale-of-data opt-out → `analytics`
 * - otherwise → `marketing`
 * Any error is no signal: `unknown`, never a grant.
 */
export function consentScope(snapshot: ScopeInput): ConsentScope {
  try {
    if (!snapshot || snapshot.decided !== true || !snapshot.categories) return "unknown";
    const c = snapshot.categories;
    if (c.analytics !== true) return "denied";
    if (c.marketing !== true || snapshot.gpc === true || c.saleOfData === false) return "analytics";
    return "marketing";
  } catch {
    return "unknown";
  }
}

const ORDER: readonly ConsentScope[] = ["denied", "analytics", "marketing"];

/** Combine several sources: ignore `unknown` (no signal); if none answered, `unknown`; otherwise the most restrictive wins. */
export function combineScopes(scopes: readonly ConsentScope[]): ConsentScope {
  let best = -1;
  for (const s of scopes) {
    const i = ORDER.indexOf(s);
    if (i !== -1 && (best === -1 || i < best)) best = i;
  }
  return best === -1 ? "unknown" : ORDER[best]!;
}
