// The page's current CMP instance, set by init(). One per window.
import type { Cmp } from "./cmp.ts";

const KEY = "__archwayCmpInstance";
type Holder = { [KEY]?: Cmp };

export function getCmp(win: Window | undefined = typeof window === "undefined" ? undefined : window): Cmp | null {
  try { return (win as (Window & Holder) | undefined)?.[KEY] ?? null; } catch { return null; }
}
export function setCmp(win: Window, cmp: Cmp | null): void {
  try {
    if (cmp) Object.defineProperty(win, KEY, { configurable: true, enumerable: false, writable: true, value: cmp });
    else delete (win as Window & Holder)[KEY];
  } catch { /* a frozen window cannot hold it */ }
}
