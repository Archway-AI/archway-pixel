// The CMP's consent state and how it is derived from a rule, a stored or given choice, and GPC.
import { applyGpc } from "./gpc.ts";
import { regionCode } from "./region.ts";
import type { RegionRule } from "./region.ts";
import { consentScope } from "./scope.ts";
import type { Categories, Category, ConsentAction, ConsentScope, ConsentSource, Region } from "./types.ts";

export type ConsentState = {
  /** True once the visitor chose, or when the region rule needs no prompt (opt-out). Same meaning as the pixel's `decided`. */
  decided: boolean;
  /** The visitor's own choice, or null before one. A category in `unset` holds the value that applied when the choice was made, not an answer. */
  choice: Categories | null;
  /** Categories the visitor never specified (a partial `setTrackingConsent`). Shopify reports them as `''`. Empty after Accept all, Reject all or a full save. */
  unset: readonly Category[];
  /** What is allowed now: the choice (or rule defaults), after the GPC cap. */
  categories: Categories;
  consentScope: ConsentScope;
  region: Region | null;
  /** `US-CA`, `DE`, or "" */
  regionCode: string;
  rule: RegionRule;
  gpc: boolean;
  policyRevision: string;
  source: ConsentSource;
  action: ConsentAction | null;
  updatedAt: number | null;
};

/** The one rule for a refusal that outlives its revision: a category refused there stays off, whatever the choice or the defaults say. Only an explicit yes under this revision lifts it. */
export const withRefusals = (base: Categories, refused: Categories | null | undefined): Categories => (refused ? { analytics: base.analytics && refused.analytics, marketing: base.marketing && refused.marketing, preferences: base.preferences && refused.preferences, saleOfData: base.saleOfData && refused.saleOfData } : base);

export function deriveState(input: { /** Categories refused in a cookie of another policy revision: they stay off whatever the choice or the defaults say. */ refused?: Categories | null; rule: RegionRule; region: Region | null; choice: Categories | null; unset?: readonly Category[]; gpc: boolean; policyRevision: string; source: ConsentSource; action: ConsentAction | null; updatedAt: number | null }): ConsentState {
  const { refused, ...rest } = input;
  const base = input.choice ?? input.rule.defaults;
  const categories = applyGpc(withRefusals(base, refused), input.gpc);
  const unset = input.choice ? (input.unset ?? []) : [];
  // Where consent is opt-in, the answer is known once analytics is specified: a choice that only sets sale_of_data leaves the question open.
  const decided = input.rule.model === "opt-out" || (input.choice !== null && !unset.includes("analytics"));
  return Object.freeze({ ...rest, unset, categories, decided, regionCode: regionCode(input.region), consentScope: consentScope({ decided, categories, gpc: input.gpc }) });
}

/** The pixel's `ConsentSnapshot` shape (packages/pixel/src/consent.ts). */
export const toSnapshot = (s: ConsentState) => ({ decided: s.decided, categories: { ...s.categories }, region: s.regionCode || undefined, source: "cmp" as const, gpc: s.gpc || undefined });
