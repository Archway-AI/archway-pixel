// Browser-side checks of an event before it is queued. Zod stays out of the bundle, so these are hand-written and small; a test holds them to the zod schema
// (the same cases must fail both). They cover the three ways a bad event does harm downstream: an unknown name, an amount that is not an integer count of minor units,
// and a currency that is not an ISO 4217 code. Anything else a collector can refuse is the collector's to refuse.
import { isCustomName, isEventName, ISO_4217 } from "./names.ts";

const CURRENCIES: ReadonlySet<string> = new Set(ISO_4217);
const MAX_DEPTH = 6;

/** The first problem in a documented event's properties, or null. `*_minor` is a non-negative safe integer and `currency` an ISO 4217 code, at any depth (products, product). */
export function propertyProblem(value: unknown, depth = 0): string | null {
  if (depth > MAX_DEPTH || !value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const item of value) { const p = propertyProblem(item, depth + 1); if (p) return p; }
    return null;
  }
  for (const key of Object.keys(value)) {
    const v = (value as Record<string, unknown>)[key];
    if (v === undefined) continue;
    if (key.endsWith("_minor") && !(typeof v === "number" && Number.isSafeInteger(v) && v >= 0)) return `${key} must be a non-negative integer count of minor units, got ${JSON.stringify(v)}`;
    if (key === "currency" && !(typeof v === "string" && CURRENCIES.has(v))) return `currency must be an ISO 4217 code in capitals, got ${JSON.stringify(v)}`;
    if (typeof v === "object") { const p = propertyProblem(v, depth + 1); if (p) return p; }
  }
  return null;
}

/** Why `pixel.track(name, properties)` refuses an event, or null when it takes it. */
export function trackProblem(name: string, properties: unknown): string | null {
  if (!isEventName(name)) return `"${name}" is not a documented event name; send a custom event with pixel.custom()`;
  return propertyProblem(properties);
}

/** Why `pixel.custom(name, ...)` refuses an event, or null. A custom name is not a documented name, so a typo of one never passes as a custom event by accident. */
export function customProblem(name: unknown): string | null {
  if (typeof name === "string" && isEventName(name)) return `"${name}" is a documented event name; send it with pixel.track()`;
  return isCustomName(name) ? null : `a custom event name is a letter followed by up to 63 letters, digits and _ . : - (got ${JSON.stringify(name)})`;
}
