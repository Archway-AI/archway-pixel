// A framework-free banner state machine. Views: closed, first-layer, preferences.
// Actions: acceptAll, rejectAll, save, withdraw, reopen (plus customize, toggle and escape for the UI).
import type { Cmp } from "../cmp.ts";
import type { Categories, Category } from "../types.ts";

export type BannerView = "closed" | "first-layer" | "preferences";
export type BannerState = { view: BannerView; draft: Categories; announcement: string; gpc: boolean; model: "opt-in" | "opt-out"; decided: boolean; hasChoice: boolean };
export type BannerAction =
  | { type: "acceptAll" } | { type: "rejectAll" } | { type: "save" } | { type: "withdraw" }
  | { type: "reopen" } | { type: "customize" } | { type: "escape" } | { type: "toggle"; category: Category; value: boolean };
export type BannerController = {
  getState(): BannerState;
  subscribe(listener: (s: BannerState) => void): () => void;
  dispatch(action: BannerAction): void;
  destroy(): void;
};

/** Categories with a visible toggle: all four in opt-out regions; in opt-in regions sale of data follows marketing. */
export const visibleCategories = (model: "opt-in" | "opt-out"): Category[] => (model === "opt-out" ? ["analytics", "marketing", "preferences", "saleOfData"] : ["analytics", "marketing", "preferences"]);

export function createBannerController(cmp: Cmp, messages: { saved: string; withdrawn: string; opened: string }): BannerController {
  const fromCmp = () => cmp.getState();
  const draftFrom = () => ({ ...fromCmp().categories }); // what applies now: a refusal of another revision or a GPC objection is off here too
  const base = () => { const s = fromCmp(); return { gpc: s.gpc, model: s.rule.model, decided: s.decided, hasChoice: s.choice !== null }; };
  let state: BannerState = { view: cmp.shouldShowBanner() ? "first-layer" : "closed", draft: draftFrom(), announcement: "", ...base() };
  const listeners = new Set<(s: BannerState) => void>();
  const set = (next: Partial<BannerState>) => {
    state = { ...state, ...base(), ...next };
    for (const l of [...listeners]) { try { l(state); } catch { /* a renderer error must not block the others */ } }
  };
  const unsubscribe = cmp.subscribe(() => set({}));
  const closeWith = (announcement: string) => set({ view: "closed", draft: draftFrom(), announcement });

  return {
    getState: () => state,
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
    dispatch(action) {
      switch (action.type) {
        case "acceptAll": cmp.acceptAll(); return closeWith(messages.saved);
        case "rejectAll": cmp.rejectAll(); return closeWith(messages.saved);
        case "save": {
          const draft = { ...state.draft };
          if (!visibleCategories(state.model).includes("saleOfData")) draft.saleOfData = draft.marketing;
          cmp.save(draft);
          return closeWith(messages.saved);
        }
        case "withdraw": cmp.withdraw(); return closeWith(messages.withdrawn);
        case "reopen": return set({ view: "preferences", draft: draftFrom(), announcement: messages.opened });
        case "customize": return state.view === "first-layer" ? set({ view: "preferences", draft: draftFrom(), announcement: "" }) : undefined;
        // Escape closes the preferences layer only: back to the first layer while an answer is still owed, otherwise closed.
        case "escape": return state.view === "preferences" ? set({ view: cmp.shouldShowBanner() ? "first-layer" : "closed", announcement: "" }) : undefined;
        case "toggle": return state.view === "preferences" ? set({ draft: { ...state.draft, [action.category]: action.value } }) : undefined;
      }
    },
    destroy() { unsubscribe(); listeners.clear(); },
  };
}
