// Internal consent-change notification channel for `manualConsent()` -> opt-in modules (`@archwayai/pixel/in-app`).
// Kept side-effect-free (lazy Set) and only called inside `manualConsent().set()`, so it is completely tree-shaken
// out of the core, Shopify, and CMP browser bundles (+0 B).
let observers: Set<() => void> | undefined;

export function notifyManualConsentChange(): void {
  if (!observers) return;
  for (const listener of [...observers]) {
    try {
      listener();
    } catch {
      // Isolate observer failures so one evaluator cannot block sibling observers.
    }
  }
}

export function observeManualConsentChanges(listener: () => void): () => void {
  observers ??= new Set();
  observers.add(listener);
  return () => {
    observers?.delete(listener);
    if (observers?.size === 0) observers = undefined;
  };
}
