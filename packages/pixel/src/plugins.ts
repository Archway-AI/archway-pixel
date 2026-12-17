// Opt-in 5-phase PixelPlugin bus (`@archwayai/pixel/plugins`). Kept out of the core <6 KB gzip bundle.
import { consentBlock } from "./consent.ts";
import type { Pixel } from "./pixel.ts";
import { getEventOrigin, setEventOrigin } from "./provenance.ts";
import type { ArchwayEvent, ConsentBlock } from "./spec/types.ts";

export type PluginPhase = "before" | "enrichment" | "destination" | "after" | "utility";
export type ConsentRequirement = "none" | "analytics" | "marketing";

export interface PluginBusOptions {
  readonly autoSubscribe?: boolean;
  readonly onError?: (error: unknown, event: ArchwayEvent) => void;
}

export interface PixelPluginContext {
  event: ArchwayEvent;
  readonly consent: ConsentBlock;
  readonly cancelled: boolean;
  readonly cancelReason: string | null;
  cancel(reason: string): void;
  /** Async-safe non-blocking self-deregistration; deferred unload settles before process()/flush()/destroy(). */
  deregisterSelf(): void;
  /** Async-safe non-blocking same-name self-replacement; deferred unload + load settles before process()/flush()/destroy(). */
  replaceSelf(next: PixelPlugin): void;
}

export interface PixelPlugin {
  readonly name: string;
  readonly type: PluginPhase;
  readonly requiredConsent?: ConsentRequirement;
  isLoaded(): boolean;
  load?(pixel: Pixel): Promise<void> | void;
  unload?(): Promise<void> | void;
  handle?(ctx: PixelPluginContext): Promise<PixelPluginContext | void> | PixelPluginContext | void;
}

export interface PluginBus {
  register(plugin: PixelPlugin): Promise<void>;
  deregister(name: string): Promise<void>;
  list(): readonly PixelPlugin[];
  /** Runs one event through the 5-phase pipeline and resolves when all destination/after plugins settle. */
  process(event: ArchwayEvent): Promise<{ readonly cancelled: boolean; readonly cancelReason: string | null; readonly event: ArchwayEvent }>;
  /** Resolves once all in-flight plugin pipelines have settled. */
  flush(): Promise<void>;
  destroy(): Promise<void>;
}

function consentAllows(consent: ConsentBlock, req: ConsentRequirement): boolean {
  if (req === "none") return true;
  if (req === "marketing") return consent.consent_scope === "marketing" && !consent.gpc;
  return consent.consent_scope === "analytics" || consent.consent_scope === "marketing";
}

const CLONE_FALLBACK = Symbol("clone_fallback");
const FAST_CLONE_NODE_CAP = 512;

function fastCloneValue(v: unknown, depth: number, budget: { left: number }): unknown {
  if (v === null) return null;
  const t = typeof v;
  if (t === "string" || t === "number" || t === "boolean" || t === "undefined" || t === "bigint") return v;
  if (t !== "object" || depth > 32 || --budget.left < 0) return CLONE_FALLBACK;
  if (Array.isArray(v)) {
    const len = v.length;
    if (len > FAST_CLONE_NODE_CAP) return CLONE_FALLBACK;
    const out = new Array(len);
    for (let i = 0; i < len; i++) {
      if (!Object.hasOwn(v, i)) continue;
      const item = fastCloneValue(v[i], depth + 1, budget);
      if (item === CLONE_FALLBACK) return CLONE_FALLBACK;
      out[i] = item;
    }
    return out;
  }
  const proto = Object.getPrototypeOf(v);
  if (proto === Object.prototype || proto === null) {
    const out: Record<string, unknown> = proto === null ? Object.create(null) : {};
    const src = v as Record<string, unknown>;
    for (const key in src) {
      if (!Object.hasOwn(src, key)) continue;
      if (key === "__proto__") return CLONE_FALLBACK;
      const cloned = fastCloneValue(src[key], depth + 1, budget);
      if (cloned === CLONE_FALLBACK) return CLONE_FALLBACK;
      out[key] = cloned;
    }
    return out;
  }
  if (v instanceof Date) return new Date(v.getTime());
  return CLONE_FALLBACK;
}

function cloneEvent(event: ArchwayEvent): ArchwayEvent {
  const fast = fastCloneValue(event, 0, { left: FAST_CLONE_NODE_CAP });
  if (fast !== CLONE_FALLBACK) return fast as ArchwayEvent;
  if (typeof structuredClone === "function") return structuredClone(event);
  return JSON.parse(JSON.stringify(event)) as ArchwayEvent;
}

type SelfLifecycleControls = {
  deregisterSelf(): void;
  replaceSelf(next: PixelPlugin): void;
};

const NOOP_SELF_CONTROLS: SelfLifecycleControls = {
  deregisterSelf() {},
  replaceSelf() {},
};

function makeContext(
  event: ArchwayEvent,
  capturedConsent: Readonly<ConsentBlock>,
  selfControls: SelfLifecycleControls = NOOP_SELF_CONTROLS,
): { ctx: PixelPluginContext; getCancelled(): { cancelled: boolean; reason: string | null }; forEntry(controls: SelfLifecycleControls): PixelPluginContext } {
  let cancelled = false;
  let cancelReason: string | null = null;
  const makeView = (controls: SelfLifecycleControls): PixelPluginContext => ({
    get event() {
      return event;
    },
    set event(next: ArchwayEvent) {
      event = next;
    },
    get consent() {
      return capturedConsent;
    },
    get cancelled() {
      return cancelled;
    },
    get cancelReason() {
      return cancelReason;
    },
    cancel(reason: string) {
      cancelled = true;
      cancelReason = reason;
    },
    deregisterSelf() {
      controls.deregisterSelf();
    },
    replaceSelf(next: PixelPlugin) {
      controls.replaceSelf(next);
    },
  });
  return {
    ctx: makeView(selfControls),
    getCancelled: () => ({ cancelled, reason: cancelReason }),
    forEntry: makeView,
  };
}

function redactForLiveConsent(
  event: ArchwayEvent,
  capturedConsent: Readonly<ConsentBlock>,
  liveConsent: ConsentBlock,
): void {
  const clickIds = event.context?.click_ids;
  if (!clickIds) return;
  const adAllowed =
    capturedConsent.ad_storage === "granted" &&
    !capturedConsent.gpc &&
    liveConsent.ad_storage === "granted" &&
    !liveConsent.gpc;
  if (adAllowed) return;
  const analyticsAllowed =
    consentAllows(capturedConsent, "analytics") && consentAllows(liveConsent, "analytics");
  if (analyticsAllowed && typeof clickIds.ga === "string" && clickIds.ga.length > 0) {
    event.context = { ...event.context, click_ids: { ga: clickIds.ga } };
  } else {
    event.context = { ...event.context, click_ids: undefined };
  }
}

interface PluginEntry {
  readonly plugin: PixelPlugin;
  removed: boolean;
  unloaded: boolean;
  loadSucceeded: boolean;
  selfTeardownDeferred: boolean;
  loadPromise: Promise<void> | null;
  unloadPromise: Promise<void> | null;
  deferredLifecycle: Promise<void> | null;
  syncDepth: number;
  readonly activeHandlers: Set<Promise<void>>;
}

/**
 * Creates a 5-phase plugin bus attached to a Pixel instance:
 *   1. `before` (serial, cancellable)
 *   2. `enrichment` (serial, transforms event)
 *   3. `destination` (parallel on isolated deep clones, consent-gated per plugin)
 *   4. `after` (parallel observers on isolated clones)
 */
export function createPluginBus(pixel: Pixel, options: PluginBusOptions = {}): PluginBus {
  const entries = new Map<string, PluginEntry>();
  const lifecycleByName = new Map<string, Promise<void>>();
  const inflight = new Set<Promise<unknown>>();
  const pendingTeardowns = new Set<Promise<void>>();
  const activeHandlerStack: PluginEntry[] = [];
  let destroyed = false;
  let phaseDirty = true;
  const phaseCache: Record<PluginPhase, PluginEntry[]> = { before: [], enrichment: [], destination: [], after: [], utility: [] };
  const rebuildPhases = () => {
    phaseCache.before = [];
    phaseCache.enrichment = [];
    phaseCache.destination = [];
    phaseCache.after = [];
    phaseCache.utility = [];
    for (const e of entries.values()) {
      if (!e.removed) phaseCache[e.plugin.type].push(e);
    }
    phaseDirty = false;
  };
  const byPhase = (phase: PluginPhase): readonly PluginEntry[] => {
    if (phaseDirty) rebuildPhases();
    return phaseCache[phase];
  };
  const markPhasesDirty = () => { phaseDirty = true; };

  const isActive = (entry: PluginEntry): boolean =>
    !entry.removed && entries.get(entry.plugin.name) === entry && entry.plugin.isLoaded();

  const enqueueLifecycle = (name: string, op: () => Promise<void>): Promise<void> => {
    const prev = lifecycleByName.get(name);
    const run = prev ? prev.then(op) : op();
    const clear = () => {
      if (lifecycleByName.get(name) === tail) lifecycleByName.delete(name);
    };
    const tail = run.then(clear, clear);
    lifecycleByName.set(name, tail);
    return run.finally(clear);
  };

  // Enforce the intersection of the event's immutable captured consent and the visitor's live pixel consent.
  const isAuthorized = (
    capturedConsent: Readonly<ConsentBlock>,
    req: ConsentRequirement,
    liveConsent: ConsentBlock = consentBlock(pixel.consent),
  ): boolean => {
    if (req === "none") return true;
    return consentAllows(capturedConsent, req) && consentAllows(liveConsent, req);
  };

  const isThenable = (v: unknown): v is PromiseLike<unknown> =>
    v !== null && (typeof v === "object" || typeof v === "function") && typeof (v as PromiseLike<unknown>).then === "function";

  const runHandlerSyncOrAsync = <T>(entry: PluginEntry, invoke: () => Promise<T> | T): Promise<T> | T => {
    entry.syncDepth += 1;
    activeHandlerStack.push(entry);
    let result: Promise<T> | T;
    let thenable: boolean;
    try {
      result = invoke();
    } catch (error) {
      activeHandlerStack.pop();
      entry.syncDepth -= 1;
      throw error;
    }
    activeHandlerStack.pop();
    try {
      thenable = isThenable(result);
    } catch (error) {
      entry.syncDepth -= 1;
      throw error;
    }
    if (!thenable) {
      entry.syncDepth -= 1;
      if (entry.selfTeardownDeferred && entry.syncDepth === 0 && entry.activeHandlers.size === 0) {
        const pending = entry.unloadPromise ?? entry.deferredLifecycle;
        if (pending) return pending.catch(() => undefined).then(() => result as T);
      }
      return result;
    }
    let settle!: () => void;
    const tracked = new Promise<void>((resolve) => { settle = resolve; });
    entry.activeHandlers.add(tracked);
    entry.syncDepth -= 1;
    return (async () => {
      try {
        return await result;
      } finally {
        entry.activeHandlers.delete(tracked);
        settle();
        if (entry.selfTeardownDeferred && entry.syncDepth === 0 && entry.activeHandlers.size === 0) {
          const pending = entry.unloadPromise ?? entry.deferredLifecycle;
          if (pending) await pending.catch(() => undefined);
        }
      }
    })();
  };

  const startLoad = (entry: PluginEntry): Promise<void> => {
    const p = (async () => {
      await entry.plugin.load!(pixel);
      entry.loadSucceeded = true;
    })();
    entry.loadPromise = p;
    void p.then(
      () => { if (entry.loadPromise === p) entry.loadPromise = null; },
      () => { if (entry.loadPromise === p) entry.loadPromise = null; },
    );
    return p;
  };

  const ensureLoaded = async (entry: PluginEntry): Promise<void> => {
    const { plugin } = entry;
    const loadPromise = entry.loadPromise ?? (plugin.load && !plugin.isLoaded() ? startLoad(entry) : null);
    if (!loadPromise) return;
    try {
      await loadPromise;
    } catch (error) {
      if (entries.get(plugin.name) === entry) { entries.delete(plugin.name); markPhasesDirty(); }
      if (entry.removed || destroyed) {
        await teardownEntry(entry).catch(() => undefined);
      }
      throw error;
    }
    if (entry.removed || destroyed) {
      await teardownEntry(entry).catch(() => undefined);
    }
  };

  const teardownEntry = (entry: PluginEntry): Promise<void> => {
    if (!entry.removed) { entry.removed = true; markPhasesDirty(); }
    if (entry.unloadPromise) return entry.unloadPromise;
    const p = (async () => {
      let shouldUnload = !entry.loadPromise || entry.loadSucceeded;
      if (entry.loadPromise) {
        try {
          await entry.loadPromise;
          shouldUnload = true;
        } catch {
          shouldUnload = entry.plugin.isLoaded();
        }
      }
      while (entry.syncDepth > 0 || entry.activeHandlers.size > 0) {
        if (entry.activeHandlers.size > 0) await Promise.allSettled([...entry.activeHandlers]);
        else await Promise.resolve();
      }
      if (!entry.unloaded && shouldUnload) {
        entry.unloaded = true;
        await entry.plugin.unload?.();
      }
    })();
    entry.unloadPromise = p;
    pendingTeardowns.add(p);
    void p.then(
      () => { pendingTeardowns.delete(p); },
      () => { pendingTeardowns.delete(p); },
    );
    return p;
  };

  async function runPipeline(input: ArchwayEvent): Promise<{ readonly cancelled: boolean; readonly cancelReason: string | null; readonly event: ArchwayEvent }> {
    const capturedConsent: Readonly<ConsentBlock> = Object.freeze({ ...input.consent });
    const capturedOrigin = getEventOrigin(input);
    const initialEvent = cloneEvent(input);
    if (capturedOrigin) setEventOrigin(initialEvent, capturedOrigin);
    const { ctx, getCancelled, forEntry } = makeContext(initialEvent, capturedConsent);

    // Phase 1: before (serial, cancellable)
    const beforeList = byPhase("before");
    for (let i = 0; i < beforeList.length; i++) {
      const entry = beforeList[i]!;
      const { plugin } = entry;
      if (!isActive(entry) || !plugin.handle) continue;
      const liveConsent = consentBlock(pixel.consent);
      if (!isAuthorized(capturedConsent, plugin.requiredConsent ?? "none", liveConsent)) continue;
      redactForLiveConsent(ctx.event, capturedConsent, liveConsent);
      const entryCtx = forEntry(selfControlsFor(entry));
      const maybeNext = runHandlerSyncOrAsync(entry, () => plugin.handle!(entryCtx));
      const next = isThenable(maybeNext) ? await maybeNext : maybeNext;
      if (next) ctx.event = next.event;
      ctx.event.consent = { ...capturedConsent };
      if (capturedOrigin) setEventOrigin(ctx.event, capturedOrigin);
      if (getCancelled().cancelled) {
        redactForLiveConsent(ctx.event, capturedConsent, consentBlock(pixel.consent));
        return { cancelled: true, cancelReason: getCancelled().reason, event: ctx.event };
      }
    }

    // Phase 2: enrichment (serial)
    const enrichList = byPhase("enrichment");
    for (let i = 0; i < enrichList.length; i++) {
      const entry = enrichList[i]!;
      const { plugin } = entry;
      if (!isActive(entry) || !plugin.handle) continue;
      const liveConsent = consentBlock(pixel.consent);
      if (!isAuthorized(capturedConsent, plugin.requiredConsent ?? "analytics", liveConsent)) continue;
      redactForLiveConsent(ctx.event, capturedConsent, liveConsent);
      const entryCtx = forEntry(selfControlsFor(entry));
      const maybeNext = runHandlerSyncOrAsync(entry, () => plugin.handle!(entryCtx));
      const next = isThenable(maybeNext) ? await maybeNext : maybeNext;
      if (next) ctx.event = next.event;
      ctx.event.consent = { ...capturedConsent };
      if (capturedOrigin) setEventOrigin(ctx.event, capturedOrigin);
      if (getCancelled().cancelled) {
        redactForLiveConsent(ctx.event, capturedConsent, consentBlock(pixel.consent));
        return { cancelled: true, cancelReason: getCancelled().reason, event: ctx.event };
      }
    }

    const runParallelPhase = async (list: readonly PluginEntry[], defaultReq: ConsentRequirement) => {
      if (!list.length) return;
      let pending: Promise<unknown>[] | undefined;
      for (let i = 0; i < list.length; i++) {
        const entry = list[i]!;
        try {
          const { plugin } = entry;
          if (!isActive(entry) || !plugin.handle) continue;
          const liveConsent = consentBlock(pixel.consent);
          if (!isAuthorized(capturedConsent, plugin.requiredConsent ?? defaultReq, liveConsent)) continue;
          const cloned = cloneEvent(ctx.event);
          cloned.consent = { ...capturedConsent };
          redactForLiveConsent(cloned, capturedConsent, liveConsent);
          if (capturedOrigin) setEventOrigin(cloned, capturedOrigin);
          const isolated = makeContext(cloned, capturedConsent, selfControlsFor(entry));
          const out = runHandlerSyncOrAsync(entry, () => plugin.handle!(isolated.ctx));
          if (isThenable(out)) {
            if (!pending) pending = [];
            pending.push(Promise.resolve(out));
          }
        } catch {
          // Match Promise.allSettled isolation so any per-plugin error (including isLoaded/clone/handle) never skips sibling plugins or leaks pending rejections.
        }
      }
      if (pending) await Promise.allSettled(pending);
    };

    // Phase 3: destination (parallel on isolated clones; live consent & click_ids redaction rechecked immediately before each handler)
    await runParallelPhase(byPhase("destination"), "analytics");

    // Phase 4: after (parallel observers; live consent & click_ids redaction rechecked immediately before each handler)
    await runParallelPhase(byPhase("after"), "none");

    redactForLiveConsent(ctx.event, capturedConsent, consentBlock(pixel.consent));
    return { cancelled: false, cancelReason: null, event: ctx.event };
  }

  function process(input: ArchwayEvent): Promise<{ readonly cancelled: boolean; readonly cancelReason: string | null; readonly event: ArchwayEvent }> {
    const p = runPipeline(input);
    inflight.add(p);
    void p.then(
      () => { inflight.delete(p); },
      () => { inflight.delete(p); },
    );
    return p;
  }

  // Subscribe consent-exempt so `before` and `after` plugins with requiredConsent: "none" still see events,
  // while `enrichment` and `destination` plugins enforce their declared `requiredConsent` on every event.
  const unsubscribe =
    options.autoSubscribe === false
      ? () => {}
      : pixel.subscribe(
          "all_events",
          (event) => {
            const p = process(event).catch((error: unknown) => {
              try {
                options.onError?.(error, event);
              } catch {
                // Prevent observer errors from becoming unhandled rejections.
              }
            });
            inflight.add(p);
            void p.then(
              () => { inflight.delete(p); },
              () => { inflight.delete(p); },
            );
          },
          { consentExempt: true },
        );

  const registerInternal = (plugin: PixelPlugin, selfEntry?: PluginEntry): Promise<void> => {
    if (destroyed) return Promise.resolve();
    const selfActiveEntry = selfEntry ?? activeHandlerStack.find((e) => e.plugin.name === plugin.name);
    const queued = enqueueLifecycle(plugin.name, async () => {
      if (destroyed) return;
      const existing = entries.get(plugin.name);
      if (existing && existing.plugin !== plugin) {
        entries.delete(plugin.name);
        markPhasesDirty();
        await teardownEntry(existing);
        if (destroyed) return;
      } else if (existing && existing.plugin === plugin) {
        await ensureLoaded(existing);
        return;
      }

      const entry: PluginEntry = {
        plugin,
        removed: false,
        unloaded: false,
        loadSucceeded: plugin.isLoaded(),
        selfTeardownDeferred: false,
        loadPromise: null,
        unloadPromise: null,
        deferredLifecycle: null,
        syncDepth: 0,
        activeHandlers: new Set(),
      };
      entries.set(plugin.name, entry);
      markPhasesDirty();
      await ensureLoaded(entry);
    });
    if (selfActiveEntry && (selfActiveEntry.plugin !== plugin || selfActiveEntry.removed)) {
      selfActiveEntry.selfTeardownDeferred = true;
      selfActiveEntry.deferredLifecycle = queued;
      void queued.catch(() => undefined);
      return Promise.resolve();
    }
    return queued;
  };

  const deregisterInternal = (name: string, selfEntry?: PluginEntry): Promise<void> => {
    const immediate = entries.get(name);
    const selfActiveEntry = selfEntry ?? activeHandlerStack.find((e) => e.plugin.name === name);
    if (immediate && (!selfEntry || immediate === selfEntry)) {
      immediate.removed = true;
      entries.delete(name);
      markPhasesDirty();
    }
    const targetEntry = selfEntry ?? immediate;
    const queued = enqueueLifecycle(name, async () => {
      if (targetEntry) {
        await teardownEntry(targetEntry);
        return;
      }
      const existing = entries.get(name);
      if (!existing) return;
      entries.delete(name);
      markPhasesDirty();
      await teardownEntry(existing);
    });
    if (selfActiveEntry) {
      selfActiveEntry.selfTeardownDeferred = true;
      selfActiveEntry.deferredLifecycle = queued;
      void queued.catch(() => undefined);
      return Promise.resolve();
    }
    return queued;
  };

  const selfControlsFor = (entry: PluginEntry): SelfLifecycleControls => ({
    deregisterSelf() {
      void deregisterInternal(entry.plugin.name, entry);
    },
    replaceSelf(next: PixelPlugin) {
      if (next.name !== entry.plugin.name) {
        throw new RangeError(`replaceSelf requires matching plugin name "${entry.plugin.name}", received "${next.name}"`);
      }
      void registerInternal(next, entry);
    },
  });

  return {
    register(plugin: PixelPlugin): Promise<void> {
      return registerInternal(plugin);
    },
    deregister(name: string): Promise<void> {
      return deregisterInternal(name);
    },
    list: () => [...entries.values()].filter((e) => !e.removed).map((e) => e.plugin),
    process,
    async flush(): Promise<void> {
      while (inflight.size > 0) await Promise.allSettled([...inflight]);
    },
    async destroy(): Promise<void> {
      destroyed = true;
      unsubscribe();
      while (inflight.size > 0) await Promise.allSettled([...inflight]);
      const errors: unknown[] = [];
      const seenTeardowns = new Set<Promise<void>>();
      while (entries.size > 0 || pendingTeardowns.size > 0 || lifecycleByName.size > 0) {
        const toUnload = [...entries.values()];
        entries.clear();
        markPhasesDirty();
        const batchTeardowns: Promise<void>[] = [];
        for (const p of pendingTeardowns) {
          if (!seenTeardowns.has(p)) {
            seenTeardowns.add(p);
            batchTeardowns.push(p);
          }
        }
        for (const entry of toUnload) {
          const p = teardownEntry(entry);
          if (!seenTeardowns.has(p)) {
            seenTeardowns.add(p);
            batchTeardowns.push(p);
          }
        }
        const pendingOps = [...lifecycleByName.values()];
        const [teardownResults] = await Promise.all([
          Promise.allSettled(batchTeardowns),
          Promise.allSettled(pendingOps),
        ]);
        for (const r of teardownResults) {
          if (r.status === "rejected") errors.push(r.reason);
        }
      }
      if (errors.length === 1) throw errors[0];
      if (errors.length > 1) throw new AggregateError(errors, "One or more plugins failed to unload");
    },
  };
}
