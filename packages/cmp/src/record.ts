// recordConsent: POST each consent record to a configured endpoint (none by default) for an append-only
// consent store. The body is documented in docs/consent-record.md. sendBeacon first, then fetch with keepalive; text/plain avoids a CORS preflight.
import type { CmpPlugin } from "./cmp.ts";
import { readCookie } from "./cookie.ts";
import type { ConsentState } from "./state.ts";
import type { ConsentAction, ConsentModel, ConsentScope, ConsentSource } from "./types.ts";
import { VERSION } from "./version.ts";

export const CLIENT_ID_COOKIE = "_archway_cid";
export type RecordOptions = { endpoint: string; /** Also record `load` when a stored choice is read on a page view. Default false. */ loads?: boolean };
type Wire = { analytics: boolean; marketing: boolean; preferences: boolean; sale_of_data: boolean };

export type ConsentRecord = {
  schema: "archway.consent_record.v1";
  request_id: string;
  occurred_at: string;
  shop: string | null;
  tenant: string | null;
  client_id: string | null;
  customer_id: string | null;
  action: ConsentAction;
  source: ConsentSource;
  categories: Wire;
  choice: Wire | null;
  consent_scope: ConsentScope;
  region: string | null;
  region_rule: string;
  consent_model: ConsentModel;
  policy_revision: string;
  gpc: boolean;
  library: { name: "@archwayai/cmp"; version: string };
};

const wire = (c: { analytics: boolean; marketing: boolean; preferences: boolean; saleOfData: boolean }): Wire => ({ analytics: c.analytics, marketing: c.marketing, preferences: c.preferences, sale_of_data: c.saleOfData });

function uuid(win: Window): string {
  try {
    if (typeof win.crypto?.randomUUID === "function") return win.crypto.randomUUID();
  } catch { /* fall through */ }
  const b = new Uint8Array(16);
  try { win.crypto.getRandomValues(b); } catch { for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
  b[6] = (b[6]! & 0x0f) | 0x40; b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function buildConsentRecord(win: Window, state: ConsentState, action: ConsentAction, ids: { shop?: string; tenant?: string; customerId?: string | null }, now = Date.now()): ConsentRecord {
  return {
    schema: "archway.consent_record.v1",
    request_id: uuid(win),
    occurred_at: new Date(now).toISOString(),
    shop: ids.shop ?? null,
    tenant: ids.tenant ?? null,
    client_id: readCookie(win.document, CLIENT_ID_COOKIE),
    customer_id: ids.customerId ?? null,
    action,
    source: state.source,
    categories: wire(state.categories),
    choice: state.choice ? wire(state.choice) : null,
    consent_scope: state.consentScope,
    region: state.regionCode || null,
    region_rule: state.rule.id,
    consent_model: state.rule.model,
    policy_revision: state.policyRevision,
    gpc: state.gpc,
    library: { name: "@archwayai/cmp", version: VERSION },
  };
}

/** Send one record. Returns true when the browser accepted it for delivery. Never throws. */
export function sendConsentRecord(win: Window, endpoint: string, record: ConsentRecord): boolean {
  const body = JSON.stringify(record);
  try {
    if (typeof win.navigator?.sendBeacon === "function" && win.navigator.sendBeacon(endpoint, new Blob([body], { type: "text/plain;charset=UTF-8" }))) return true;
  } catch { /* fall back to fetch */ }
  try {
    if (typeof win.fetch === "function") {
      win.fetch(endpoint, { method: "POST", body, keepalive: true, credentials: "same-origin", headers: { "content-type": "text/plain;charset=UTF-8" } }).catch(() => undefined);
      return true;
    }
  } catch { /* nothing else to try */ }
  return false;
}

/** Plugin: records explicit choices (accept_all, reject_all, custom, withdraw), a newly observed GPC objection, and optionally loads. */
export function recordConsentPlugin(win: Window, opts: RecordOptions, ids: { shop?: string; tenant?: string; customerId?: string | null }, now: () => number): CmpPlugin {
  return (state, change) => {
    if (!opts.endpoint || !change.action) return;
    if (change.initial && change.action === "load" && !opts.loads) return;
    sendConsentRecord(win, opts.endpoint, buildConsentRecord(win, state, change.action, ids, now()));
  };
}
