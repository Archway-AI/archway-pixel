// First-party consent cookie `_archway_consent`: compact JSON with the policy revision, the visitor's categories, region, rule and time.
// SameSite=Lax, Secure on https, 180 days like #395. A different policy revision makes a stored choice invalid.
import { CATEGORIES } from "./types.ts";
import type { Categories, Category, ConsentAction } from "./types.ts";

export const CONSENT_COOKIE = "_archway_consent";
export const CONSENT_MAX_AGE_DAYS = 180;
const MS_PER_DAY = 86_400_000;

/** The stored value. `c` is null when only a GPC observation is stored. Keys stay short to keep the cookie small. */
export type StoredConsent = {
  v: 1;
  /** policy (banner) revision the choice answered */
  rev: string;
  /** analytics, marketing, preferences, sale of data as 1/0 */
  c: { a: 0 | 1; m: 0 | 1; p: 0 | 1; s: 0 | 1 } | null;
  /** region code such as `US-CA`, or "" */
  rg: string;
  /** region rule id the choice was made under */
  rl: string;
  /** time of the choice (ms since epoch) */
  t: number;
  act: ConsentAction;
  /** time a GPC objection was observed */
  gpc?: number;
  /** categories the visitor never specified (a partial `setTrackingConsent`), as letters of `amps`; absent when every category was. `c` holds their value as it applied. */
  u?: string;
};

const LETTER: Record<Category, string> = { analytics: "a", marketing: "m", preferences: "p", saleOfData: "s" };
export const packUnset = (unset: readonly Category[]): string | undefined => (unset.length ? CATEGORIES.filter((c) => unset.includes(c)).map((c) => LETTER[c]).join("") : undefined);
export const unpackUnset = (u: string | undefined): Category[] => (u ? CATEGORIES.filter((c) => u.includes(LETTER[c])) : []);

export const packCategories = (c: Categories): NonNullable<StoredConsent["c"]> => ({ a: c.analytics ? 1 : 0, m: c.marketing ? 1 : 0, p: c.preferences ? 1 : 0, s: c.saleOfData ? 1 : 0 });
export const unpackCategories = (c: NonNullable<StoredConsent["c"]>): Categories => ({ analytics: c.a === 1, marketing: c.m === 1, preferences: c.p === 1, saleOfData: c.s === 1 });

export function readCookie(doc: Document | undefined, name: string): string | null {
  try {
    const raw = doc?.cookie ?? "";
    for (let i = 0; i < raw.length; ) {
      const semi = raw.indexOf(";", i);
      const end = semi === -1 ? raw.length : semi;
      const eq = raw.indexOf("=", i);
      if (eq !== -1 && eq < end && raw.slice(i, eq).trim() === name) {
        return decodeURIComponent(raw.slice(eq + 1, end).trim());
      }
      i = end + 1;
    }
  } catch { /* unreadable */ }
  return null;
}

const bit = (x: unknown) => x === 0 || x === 1;

function validateStoredConsent(v: Partial<StoredConsent> | null, opts: { policyRevision: string; now: number; maxAgeDays?: number }, anyRevision = false): StoredConsent | null {
  const maxAge = (opts.maxAgeDays ?? CONSENT_MAX_AGE_DAYS) * MS_PER_DAY;
  if (!v || v.v !== 1 || typeof v.rev !== "string" || (!anyRevision && v.rev !== opts.policyRevision) || typeof v.t !== "number" || !(v.t <= opts.now && opts.now < v.t + maxAge)) return null;
  if (typeof v.rg !== "string" || typeof v.rl !== "string" || typeof v.act !== "string") return null;
  if (v.c !== null && !(v.c && bit(v.c.a) && bit(v.c.m) && bit(v.c.p) && bit(v.c.s))) return null;
  if (v.gpc !== undefined && typeof v.gpc !== "number") return null;
  if (v.u !== undefined && !(typeof v.u === "string" && /^[amps]{1,4}$/.test(v.u))) return null;
  return v as StoredConsent;
}

/** Parses a cookie value once: the choice if it is valid for this revision and age, the choice of another revision (`other`: only its refusals are believed), and any stored GPC observation time. */
export function parseConsentCookie(raw: string | null, opts: { policyRevision: string; now: number; maxAgeDays?: number }): { stored: StoredConsent | null; other: StoredConsent | null; gpc: number | undefined } {
  try {
    if (!raw) return { stored: null, other: null, gpc: undefined };
    const parsed = JSON.parse(raw) as Partial<StoredConsent> | null;
    const rawGpc = parsed && typeof parsed === "object" ? (parsed as { gpc?: unknown }).gpc : undefined;
    const gpc = typeof rawGpc === "number" && Number.isFinite(rawGpc) ? rawGpc : undefined;
    const stored = validateStoredConsent(parsed, opts);
    return { stored, other: stored ? null : validateStoredConsent(parsed, opts, true), gpc };
  } catch {
    return { stored: null, other: null, gpc: undefined };
  }
}

/** Reads and parses the consent cookie once, returning both the validated choice (if valid for this revision/age) and any stored GPC observation time. */
export function readConsentCookieAndGpc(
  doc: Document | undefined,
  opts: { policyRevision: string; now: number; name?: string; maxAgeDays?: number },
): { stored: StoredConsent | null; gpc: number | undefined } {
  const { stored, gpc } = parseConsentCookie(readCookie(doc, opts.name ?? CONSENT_COOKIE), opts);
  return { stored, gpc };
}

/** Parse and validate. Returns null when absent, malformed, expired, or written under a different policy revision. */
export function readConsentCookie(doc: Document | undefined, opts: { policyRevision: string; now: number; name?: string; maxAgeDays?: number }): StoredConsent | null {
  return readConsentCookieAndGpc(doc, opts).stored;
}

/** The stored GPC observation time, read regardless of policy revision or choice age (the objection has its own 180-day limit). */
export function readStoredGpc(doc: Document | undefined, name = CONSENT_COOKIE): number | undefined {
  try {
    const raw = readCookie(doc, name);
    const gpc = raw ? (JSON.parse(raw) as { gpc?: unknown }).gpc : undefined;
    return typeof gpc === "number" && Number.isFinite(gpc) ? gpc : undefined;
  } catch {
    return undefined;
  }
}

/** How many times a consent cookie was written in this page, by any instance: a read that was made after the last write is still current. */
export let cookieWrites = 0;

export function writeConsentCookie(doc: Document | undefined, value: StoredConsent, opts: { name?: string; domain?: string; maxAgeDays?: number; secure?: boolean } = {}): void {
  try {
    if (!doc) return;
    cookieWrites++;
    const secure = opts.secure ?? doc.location?.protocol === "https:";
    const maxAge = Math.round((opts.maxAgeDays ?? CONSENT_MAX_AGE_DAYS) * 86_400);
    doc.cookie = `${opts.name ?? CONSENT_COOKIE}=${encodeURIComponent(JSON.stringify(value))}; Path=/; Max-Age=${maxAge}; SameSite=Lax` + (opts.domain ? `; Domain=${opts.domain}` : "") + (secure ? "; Secure" : "");
  } catch { /* a blocked cookie must not stop the page */ }
}
