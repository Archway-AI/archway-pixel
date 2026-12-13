// Regional notices: EEA, UK, Canada, Québec, Mexico and US states.
export { createRegionalPolicySelector, readEdgeRegion, selectRegionalPolicy } from "./regions.mjs";
// The CMP's opt-in/opt-out rules table and header-provided region sources.
export { REGION_RULES, parseRegion, regionCode, regionFromHeaders, resolveRegion, ruleForRegion } from "./region.ts";
export type { RegionOverride, RegionOverrides, RegionRule } from "./region.ts";
