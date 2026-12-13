// Region rules: one typed table decides opt-in or opt-out per regional policy. The region comes from a header-provided value only;
// the CMP never asks a third party where the visitor is. Policy selection uses regions.mjs (EEA, UK, Canada, Québec, Mexico, US states).
import { selectRegionalPolicy } from "./regions.mjs";
import { ALL, NONE } from "./types.ts";
import type { Categories, ConsentModel, Region } from "./types.ts";

export type RegionRule = {
  /** Regional policy id (`eea`, `uk`, `us-ca`, …), `ch`, or an override's id. */
  id: string;
  /** `opt-in`: nothing optional until the visitor agrees, and the banner opens. `opt-out`: allowed until the visitor objects; a "Your privacy choices" control reopens it. */
  model: ConsentModel;
  /** Categories that apply before the visitor answers. */
  defaults: Categories;
  /** Suggested notice language (e.g. `fr` for Québec, `es` for Mexico). Banner text still comes from shop settings. */
  locale: string;
};
export type RegionOverride = ConsentModel | Partial<Omit<RegionRule, "defaults">> & { defaults?: Partial<Categories> };
/** Per-shop overrides keyed by `CC` or `CC-SUB` (for example `"US-NY": "opt-in"`, `"AU": { model: "opt-out" }`). The most specific key wins. */
export type RegionOverrides = Record<string, RegionOverride>;

const optIn = (id: string, locale = "en"): RegionRule => Object.freeze({ id, model: "opt-in", defaults: NONE, locale });
const optOut = (id: string, locale = "en"): RegionRule => Object.freeze({ id, model: "opt-out", defaults: ALL, locale });

/**
 * The rules table, keyed by regional policy id. Opt-in: EEA, UK, Switzerland, Canada, Québec and Mexico notices.
 * Opt-out: the US (every recognised state and territory; Shopify's own opt-out state list is unpublished, see compat.md section 8).
 * `fallback` is the strict default for an unknown country or a missing/invalid US or Canadian subdivision.
 */
export const REGION_RULES: Readonly<Record<string, RegionRule>> = Object.freeze({
  eea: optIn("eea"),
  uk: optIn("uk"),
  ch: optIn("ch"),
  ca: optIn("ca"),
  "ca-qc": optIn("ca-qc", "fr"),
  mx: optIn("mx", "es"),
  us: optOut("us"),
  "us-ca": optOut("us-ca"),
  "us-co": optOut("us-co"),
  fallback: optIn("fallback"),
});
/** Additional countries with explicit opt-in rules beyond the base table. */
const EXTRA_COUNTRIES: Readonly<Record<string, string>> = Object.freeze({ CH: "ch" });

const COUNTRY = /^[A-Z]{2}$/;
const PROVINCE = /^[A-Z0-9]{1,3}$/;

/** Parse `"DE"`, `"US-CA"`, `{ country, province }` or `{ country, subdivision }`. Anything else is `null`. */
export function parseRegion(input: unknown): Region | null {
  try {
    if (typeof input === "string") {
      const m = /^([a-z]{2})(?:-([a-z0-9]{1,3}))?$/i.exec(input.trim());
      if (!m) return null;
      return m[2] ? { country: m[1]!.toUpperCase(), province: m[2].toUpperCase() } : { country: m[1]!.toUpperCase() };
    }
    if (input && typeof input === "object") {
      const o = input as { country?: unknown; province?: unknown; subdivision?: unknown };
      const country = typeof o.country === "string" ? o.country.trim().toUpperCase() : "";
      if (!COUNTRY.test(country)) return null;
      const raw = o.province ?? o.subdivision;
      if (raw == null || raw === "") return { country };
      if (typeof raw !== "string") return null;
      const province = raw.trim().toUpperCase().replace(new RegExp(`^${country}-`), "");
      return PROVINCE.test(province) ? { country, province } : null;
    }
  } catch { /* fall through */ }
  return null;
}

export const regionCode = (r: Region | null): string => (r ? (r.province ? `${r.country}-${r.province}` : r.country) : "");

type HeaderSource = Headers | Record<string, string | string[] | undefined> | null | undefined;
function header(headers: HeaderSource, name: string): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === "function") return (headers as Headers).get(name);
  const rec = headers as Record<string, string | string[] | undefined>;
  const key = Object.keys(rec).find((k) => k.toLowerCase() === name);
  const v = key === undefined ? undefined : rec[key];
  return Array.isArray(v) ? v.join(",") : (v ?? null);
}

/**
 * Read the visitor's region from edge headers on your own server: Vercel's `x-vercel-ip-country` and `x-vercel-ip-country-region`,
 * or Cloudflare's `cf-ipcountry`. Duplicated, malformed or unknown values (`XX`, `T1`) give `null`, which selects the strict fallback.
 * Only trust these when your ingress replaces them (see `readEdgeRegion`).
 */
export function regionFromHeaders(headers: HeaderSource): Region | null {
  try {
    const vercel = header(headers, "x-vercel-ip-country");
    const country = (vercel ?? header(headers, "cf-ipcountry"))?.trim().toUpperCase() ?? "";
    if (!COUNTRY.test(country) || country === "XX" || country === "T1") return null;
    const sub = vercel ? header(headers, "x-vercel-ip-country-region") : null;
    if (sub == null || sub === "") return { country };
    return parseRegion({ country, province: sub }) ?? { country };
  } catch {
    return null;
  }
}

/** Region from (in order) `config.region`, `window.__ARCHWAY_REGION__`, then `<meta name="archway-region" content="US-CA">`. */
export function resolveRegion(configRegion: unknown, win: Window | undefined): Region | null {
  const candidates: Array<() => unknown> = [
    () => configRegion,
    () => (win as (Window & { __ARCHWAY_REGION__?: unknown }) | undefined)?.__ARCHWAY_REGION__,
    () => win?.document?.querySelector('meta[name="archway-region"]')?.getAttribute("content"),
  ];
  for (const read of candidates) {
    try {
      const value = read();
      if (value == null || value === "") continue;
      return parseRegion(value);
    } catch { /* next source */ }
  }
  return null;
}

function applyOverride(base: RegionRule, o: RegionOverride): RegionRule {
  if (o === "opt-in" || o === "opt-out") return Object.freeze({ ...base, model: o, defaults: o === "opt-in" ? NONE : ALL });
  const model = o.model === "opt-in" || o.model === "opt-out" ? o.model : base.model;
  const defaults = { ...(model === base.model ? base.defaults : model === "opt-in" ? NONE : ALL), ...(o.defaults ?? {}) };
  return Object.freeze({ id: typeof o.id === "string" ? o.id : base.id, model, defaults: Object.freeze(defaults), locale: typeof o.locale === "string" ? o.locale : base.locale });
}

/** The rule for a region: a shop override (`CC-SUB`, then `CC`) on top of the table. A missing region or any error gives `fallback` (opt-in). */
export function ruleForRegion(region: Region | null, overrides: RegionOverrides = {}): RegionRule {
  try {
    let base: RegionRule = REGION_RULES.fallback!;
    if (region) {
      const extra = EXTRA_COUNTRIES[region.country];
      const id = extra ?? selectRegionalPolicy({ country: region.country, subdivision: region.province ?? null }).id;
      base = REGION_RULES[id] ?? REGION_RULES.fallback!;
      const key = [regionCode(region), region.country].find((k) => Object.hasOwn(overrides, k));
      if (key) return applyOverride(base, overrides[key]!);
    }
    return base;
  } catch {
    return REGION_RULES.fallback!;
  }
}
