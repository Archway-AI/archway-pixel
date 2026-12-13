// React bindings: <ConsentBanner/> renders the accessible vanilla banner into a React-owned element; useConsent() reads the state.
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { Cmp } from "./cmp.ts";
import { mountBanner } from "./banner/dom.ts";
import type { BannerOptions } from "./banner/dom.ts";
import { getCmp } from "./instance.ts";
import type { ConsentState } from "./state.ts";
import type { Categories } from "./types.ts";

export type UseConsent = {
  state: ConsentState;
  acceptAll(): void;
  rejectAll(): void;
  save(categories: Partial<Categories>): void;
  withdraw(): void;
};

const noop = () => () => {};

/** The current consent state and actions, re-rendering on every change. `cmp` defaults to the instance `init()` created; null if there is none. */
export function useConsent(cmp?: Cmp | null): UseConsent | null {
  const instance = cmp ?? getCmp();
  const state = useSyncExternalStore(instance ? instance.subscribe : noop, () => instance?.getState() ?? null, () => instance?.getState() ?? null);
  return useMemo(() => (instance && state ? {
    state,
    acceptAll: () => instance.acceptAll(),
    rejectAll: () => instance.rejectAll(),
    save: (c: Partial<Categories>) => instance.save(c),
    withdraw: () => instance.withdraw(),
  } : null), [instance, state]);
}

export type ConsentBannerProps = Omit<BannerOptions, "container"> & { cmp?: Cmp | null; className?: string };

/** The Archway consent banner. Text and links come from props (shop settings). Remount with a new `key` to change them. */
export function ConsentBanner({ cmp, className, ...options }: ConsentBannerProps) {
  const host = useRef<HTMLDivElement>(null);
  const instance = cmp ?? getCmp();
  const optionsRef = useRef(options);
  optionsRef.current = options;
  useEffect(() => {
    if (!instance || !host.current) return;
    const mounted = mountBanner(instance, { ...optionsRef.current, container: host.current });
    return () => mounted.destroy();
  }, [instance]);
  return <div ref={host} className={className} data-archway-cmp-host="" />;
}

export type { BannerOptions } from "./banner/dom.ts";
export type { ConsentState } from "./state.ts";
