// Global Privacy Control (docs/compat.md section 8): `navigator.globalPrivacyControl === true` means "do not sell or share".
// Like #395, an observed objection is kept for 180 days, so a later visit without the signal still honours it.
import type { Categories } from "./types.ts";

export const GPC_OBJECTION_MS = 180 * 86_400_000;

/** True only for exactly `true`; a missing property or a throwing getter is false. */
export function readGpc(nav: Navigator | undefined): boolean {
  try {
    return (nav as (Navigator & { globalPrivacyControl?: unknown }) | undefined)?.globalPrivacyControl === true;
  } catch {
    return false;
  }
}

/** Whether an objection is in force: seen now, or seen within the last 180 days. Returns the time to store. */
export function gpcObjection(seenNow: boolean, storedAt: number | undefined, now: number): { active: boolean; observedAt?: number } {
  if (seenNow) return { active: true, observedAt: now };
  if (typeof storedAt === "number" && Number.isFinite(storedAt) && storedAt <= now && now < storedAt + GPC_OBJECTION_MS) return { active: true, observedAt: storedAt };
  return { active: false };
}

/** GPC forces sale_of_data off and caps marketing at analytics (marketing off). It never lowers analytics or preferences. */
export function applyGpc(categories: Categories, gpc: boolean): Categories {
  return gpc ? { ...categories, marketing: false, saleOfData: false } : { ...categories };
}
