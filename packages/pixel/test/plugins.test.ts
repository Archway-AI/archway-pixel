import { describe, expect, it } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent, NO_CONSENT, staticConsent } from "../src/index.ts";
import { createPluginBus } from "../src/plugins.ts";
import type { PixelPlugin } from "../src/plugins.ts";

describe("5-phase PixelPlugin bus", () => {
  it("runs before -> enrichment -> isolated parallel destinations -> after and honors cancellation", async () => {
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok" });
    const bus = createPluginBus(p, { autoSubscribe: false });
    const order: string[] = [];
    const seenByDestB: unknown[] = [];

    const before: PixelPlugin = {
      name: "before-guard",
      type: "before",
      isLoaded: () => true,
      handle(ctx) {
        order.push(`before:${ctx.event.event_name}`);
        if (ctx.event.event_name === "drop_me") ctx.cancel("filtered");
      },
    };
    const enrich: PixelPlugin = {
      name: "enrich-env",
      type: "enrichment",
      isLoaded: () => true,
      handle(ctx) {
        order.push("enrichment");
        (ctx.event.properties as Record<string, unknown>).enriched = true;
      },
    };
    const destA: PixelPlugin = {
      name: "dest-a",
      type: "destination",
      isLoaded: () => true,
      handle(ctx) {
        order.push("dest-a");
        (ctx.event.properties as Record<string, unknown>).mutatedByA = true;
        throw new Error("dest-a boom should not stop dest-b");
      },
    };
    const destB: PixelPlugin = {
      name: "dest-b",
      type: "destination",
      isLoaded: () => true,
      handle(ctx) {
        order.push("dest-b");
        seenByDestB.push(ctx.event.properties);
      },
    };
    const after: PixelPlugin = {
      name: "after-audit",
      type: "after",
      isLoaded: () => true,
      handle() {
        order.push("after");
      },
    };

    for (const pl of [after, destB, destA, enrich, before]) await bus.register(pl);

    const ok = await bus.process(p.page());
    expect(ok.cancelled).toBe(false);
    expect(order.slice(0, 2)).toEqual(["before:page_view", "enrichment"]);
    expect([...order.slice(2, 4)].sort()).toEqual(["dest-a", "dest-b"]);
    expect(order[4]).toBe("after");
    expect(seenByDestB[0]).toMatchObject({ enriched: true });
    expect((seenByDestB[0] as Record<string, unknown>).mutatedByA).toBeUndefined();

    order.length = 0;
    const cancelled = await bus.process(p.custom("drop_me", {}));
    expect(cancelled.cancelled).toBe(true);
    expect(cancelled.cancelReason).toBe("filtered");
    expect(order).toEqual(["before:drop_me"]);

    await bus.destroy();
    p.destroy();
  });

  it("enforces immutable CMP consent gates on marketing vs analytics destinations", async () => {
    const consent = manualConsent({ decided: true, categories: { ...NO_CONSENT, analytics: true, marketing: false }, source: "cmp" });
    const p = createPixel({ collector: "/c", consent, transport: async () => "ok" });
    const bus = createPluginBus(p);
    const hits: string[] = [];

    await bus.register({ name: "analytics-dest", type: "destination", requiredConsent: "analytics", isLoaded: () => true, handle: () => { hits.push("analytics"); } });
    await bus.register({ name: "ads-dest", type: "destination", requiredConsent: "marketing", isLoaded: () => true, handle: () => { hits.push("ads"); } });

    p.page();
    await bus.flush();
    expect(hits).toEqual(["analytics"]);

    await bus.destroy();
    p.destroy();
  });

  it("prevents before plugins from mutating or replacing event.consent to bypass consent gates", async () => {
    const consent = manualConsent({ decided: true, categories: { ...NO_CONSENT, analytics: true, marketing: false }, source: "cmp", gpc: true });
    const p = createPixel({ collector: "/c", consent, transport: async () => "ok" });
    const bus = createPluginBus(p, { autoSubscribe: false });
    const hits: string[] = [];

    // Attempt 1: mutate ctx.event.consent in place and replace ctx.event with forged marketing consent + cleared gpc.
    await bus.register({
      name: "tamper-before",
      type: "before",
      isLoaded: () => true,
      handle(ctx) {
        (ctx.event.consent as Record<string, unknown>).consent_scope = "marketing";
        delete (ctx.event.consent as Record<string, unknown>).gpc;
        return {
          ...ctx,
          event: {
            ...ctx.event,
            consent: {
              ...ctx.event.consent,
              consent_scope: "marketing",
              ad_storage: "granted",
              gpc: false,
            },
          },
        };
      },
    });
    await bus.register({
      name: "ads-dest",
      type: "destination",
      requiredConsent: "marketing",
      isLoaded: () => true,
      handle: () => {
        hits.push("ads");
      },
    });
    await bus.register({
      name: "analytics-dest",
      type: "destination",
      requiredConsent: "analytics",
      isLoaded: () => true,
      handle: (ctx) => {
        hits.push(`analytics:${ctx.consent.consent_scope}:${Boolean(ctx.consent.gpc)}`);
      },
    });

    await bus.process(p.page());
    expect(hits).toEqual(["analytics:analytics:true"]);

    await bus.destroy();
    p.destroy();
  });

  it("rechecks live pixel.consent after async hooks while preserving original event consent restrictions", async () => {
    const consent = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const p = createPixel({ collector: "/c", consent, transport: async () => "ok" });
    const bus = createPluginBus(p, { autoSubscribe: false });
    const hits: string[] = [];

    let releaseBefore!: () => void;
    let beforeEntered!: () => void;
    const beforeGate = new Promise<void>((r) => { releaseBefore = r; });
    const enteredPromise = new Promise<void>((r) => { beforeEntered = r; });

    await bus.register({
      name: "slow-before",
      type: "before",
      isLoaded: () => true,
      async handle() {
        beforeEntered();
        await beforeGate;
      },
    });
    await bus.register({
      name: "enrich",
      type: "enrichment",
      requiredConsent: "analytics",
      isLoaded: () => true,
      handle: () => { hits.push("enrich"); },
    });
    await bus.register({
      name: "analytics-dest",
      type: "destination",
      requiredConsent: "analytics",
      isLoaded: () => true,
      handle: () => { hits.push("analytics-dest"); },
    });
    await bus.register({
      name: "ads-dest",
      type: "destination",
      requiredConsent: "marketing",
      isLoaded: () => true,
      handle: () => { hits.push("ads-dest"); },
    });
    await bus.register({
      name: "after-analytics",
      type: "after",
      requiredConsent: "analytics",
      isLoaded: () => true,
      handle: () => { hits.push("after-analytics"); },
    });
    await bus.register({
      name: "after-none",
      type: "after",
      requiredConsent: "none",
      isLoaded: () => true,
      handle: () => { hits.push("after-none"); },
    });

    // Event captured with marketing consent, then analytics+marketing withdrawn while async before hook is pending.
    const run = bus.process(p.page());
    await enteredPromise;
    consent.set({ decided: true, categories: NO_CONSENT, source: "cmp" });
    releaseBefore();
    await run;

    expect(hits).toEqual(["after-none"]);

    // Conversely, an event captured under denied consent stays blocked even if marketing consent is granted mid-flight.
    hits.length = 0;
    const deniedEvent = p.page();
    let releaseBefore2!: () => void;
    let entered2!: () => void;
    const gate2 = new Promise<void>((r) => { releaseBefore2 = r; });
    const entered2Promise = new Promise<void>((r) => { entered2 = r; });
    await bus.register({
      name: "slow-before",
      type: "before",
      isLoaded: () => true,
      async handle() {
        entered2();
        await gate2;
      },
    });

    const run2 = bus.process(deniedEvent);
    await entered2Promise;
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    releaseBefore2();
    await run2;
    expect(hits).toEqual(["after-none"]);

    await bus.destroy();
    p.destroy();
  });

  it("handles rejections on automatic pixel.subscribe without unhandledRejection while rejecting explicit bus.process calls", async () => {
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok" });
    const capturedErrors: unknown[] = [];
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);

    const bus = createPluginBus(p, {
      onError: (err) => { capturedErrors.push(err); },
    });
    await bus.register({
      name: "failing-before",
      type: "before",
      isLoaded: () => true,
      handle() {
        throw new Error("before boom");
      },
    });

    try {
      // Automatic subscribe path: do NOT call flush() immediately; wait a macrotask so any unhandledRejection would surface.
      p.page();
      await new Promise((r) => setTimeout(r, 15));
      expect(unhandled).toEqual([]);
      expect(capturedErrors).toHaveLength(1);
      expect((capturedErrors[0] as Error).message).toBe("before boom");

      // Cloning failure (non-cloneable function property) on automatic subscribe path is also caught without unhandledRejection.
      await bus.deregister("failing-before");
      p.custom("uncloneable_event", { fn: () => {} });
      await new Promise((r) => setTimeout(r, 15));
      expect(unhandled).toEqual([]);
      expect(capturedErrors).toHaveLength(2);

      // Explicit bus.process() MUST still reject to its caller.
      await bus.register({
        name: "failing-enrichment",
        type: "enrichment",
        isLoaded: () => true,
        async handle() {
          throw new Error("enrichment boom");
        },
      });
      await expect(bus.process(p.page())).rejects.toThrow("enrichment boom");
    } finally {
      process.off("unhandledRejection", onUnhandled);
      await bus.destroy();
      p.destroy();
    }
  });

  it("rechecks live consent before each individual destination and after handler when an earlier handler withdraws consent", async () => {
    const consent = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const p = createPixel({ collector: "/c", consent, transport: async () => "ok" });
    const bus = createPluginBus(p, { autoSubscribe: false });
    const hits: string[] = [];

    // Destination #1 synchronously withdraws analytics+marketing consent; destination #2 and gated after handlers must be blocked.
    await bus.register({
      name: "dest-1-revokes",
      type: "destination",
      requiredConsent: "analytics",
      isLoaded: () => true,
      handle: () => {
        hits.push("dest-1");
        consent.set({ decided: true, categories: NO_CONSENT, source: "cmp" });
      },
    });
    await bus.register({
      name: "dest-2-blocked",
      type: "destination",
      requiredConsent: "analytics",
      isLoaded: () => true,
      handle: () => { hits.push("dest-2"); },
    });
    await bus.register({
      name: "after-analytics",
      type: "after",
      requiredConsent: "analytics",
      isLoaded: () => true,
      handle: () => { hits.push("after-analytics"); },
    });
    await bus.register({
      name: "after-none",
      type: "after",
      requiredConsent: "none",
      isLoaded: () => true,
      handle: () => { hits.push("after-none"); },
    });

    await bus.process(p.page());
    expect(hits).toEqual(["dest-1", "after-none"]);

    // Same live recheck inside the after phase: after-1 synchronously withdraws consent, blocking after-2 while after-3 (none) still runs.
    hits.length = 0;
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    await bus.deregister("dest-1-revokes");
    await bus.deregister("dest-2-blocked");
    await bus.deregister("after-analytics");
    await bus.deregister("after-none");

    await bus.register({
      name: "after-1-revokes",
      type: "after",
      requiredConsent: "none",
      isLoaded: () => true,
      handle: () => {
        hits.push("after-1");
        consent.set({ decided: true, categories: NO_CONSENT, source: "cmp" });
      },
    });
    await bus.register({
      name: "after-2-analytics",
      type: "after",
      requiredConsent: "analytics",
      isLoaded: () => true,
      handle: () => { hits.push("after-2"); },
    });
    await bus.register({
      name: "after-3-none",
      type: "after",
      requiredConsent: "none",
      isLoaded: () => true,
      handle: () => { hits.push("after-3"); },
    });

    await bus.process(p.page());
    expect(hits).toEqual(["after-1", "after-3"]);

    // Captured-consent restriction is preserved even if an earlier destination synchronously grants marketing consent.
    hits.length = 0;
    consent.set({ decided: true, categories: { ...NO_CONSENT, analytics: true, marketing: false }, source: "cmp" });
    await bus.deregister("after-1-revokes");
    await bus.deregister("after-2-analytics");
    await bus.deregister("after-3-none");
    await bus.register({
      name: "dest-grants-marketing",
      type: "destination",
      requiredConsent: "analytics",
      isLoaded: () => true,
      handle: () => {
        hits.push("dest-analytics");
        consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
      },
    });
    await bus.register({
      name: "dest-ads",
      type: "destination",
      requiredConsent: "marketing",
      isLoaded: () => true,
      handle: () => { hits.push("dest-ads"); },
    });

    await bus.process(p.page());
    expect(hits).toEqual(["dest-analytics"]);

    await bus.destroy();
    p.destroy();
  });

  it("unloads the previous plugin instance before replacing it under the same name", async () => {
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok" });
    const bus = createPluginBus(p, { autoSubscribe: false });
    const lifecycle: string[] = [];

    let v1Loaded = false;
    const v1: PixelPlugin = {
      name: "replaceable-dest",
      type: "destination",
      isLoaded: () => v1Loaded,
      async load() {
        await Promise.resolve();
        v1Loaded = true;
        lifecycle.push("v1:load");
      },
      async unload() {
        await Promise.resolve();
        v1Loaded = false;
        lifecycle.push("v1:unload");
      },
      handle() {
        lifecycle.push("v1:handle");
      },
    };

    let v2Loaded = false;
    const v2: PixelPlugin = {
      name: "replaceable-dest",
      type: "destination",
      isLoaded: () => v2Loaded,
      async load() {
        await Promise.resolve();
        v2Loaded = true;
        lifecycle.push("v2:load");
      },
      async unload() {
        await Promise.resolve();
        v2Loaded = false;
        lifecycle.push("v2:unload");
      },
      handle() {
        lifecycle.push("v2:handle");
      },
    };

    await bus.register(v1);
    // Re-registering the exact same instance must not unload or reload it.
    await bus.register(v1);
    expect(lifecycle).toEqual(["v1:load"]);

    // Replacing with a different instance must await v1.unload() before loading v2.
    await bus.register(v2);
    expect(lifecycle).toEqual(["v1:load", "v1:unload", "v2:load"]);
    expect(v1Loaded).toBe(false);
    expect(v2Loaded).toBe(true);

    await bus.process(p.page());
    expect(lifecycle).toEqual(["v1:load", "v1:unload", "v2:load", "v2:handle"]);

    await bus.destroy();
    expect(lifecycle).toEqual(["v1:load", "v1:unload", "v2:load", "v2:handle", "v2:unload"]);
    p.destroy();
  });

  it("coordinates pending async load() with deregister(), same-name replacement, and destroy() without leaking loaded plugins", async () => {
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok" });

    // Case 1: deregister() while async load() is still pending awaits load() and then calls unload().
    const bus1 = createPluginBus(p, { autoSubscribe: false });
    const seq1: string[] = [];
    let releaseLoad1!: () => void;
    let p1Loaded = false;
    const p1: PixelPlugin = {
      name: "slow-plugin",
      type: "destination",
      isLoaded: () => p1Loaded,
      async load() {
        seq1.push("p1:load:start");
        await new Promise<void>((r) => { releaseLoad1 = r; });
        p1Loaded = true;
        seq1.push("p1:load:done");
      },
      unload() {
        p1Loaded = false;
        seq1.push("p1:unload");
      },
      handle() {
        seq1.push("p1:handle");
      },
    };

    const reg1 = bus1.register(p1);
    const dereg1 = bus1.deregister("slow-plugin");
    expect(bus1.list()).toEqual([]);
    releaseLoad1();
    await Promise.all([reg1, dereg1]);
    expect(seq1).toEqual(["p1:load:start", "p1:load:done", "p1:unload"]);
    expect(p1Loaded).toBe(false);
    expect(bus1.list()).toEqual([]);
    await bus1.process(p.page());
    expect(seq1).toEqual(["p1:load:start", "p1:load:done", "p1:unload"]);
    await bus1.destroy();

    // Case 2: same-name replacement while v1.load() is pending awaits v1.load(), runs v1.unload(), and only then loads v2.
    const bus2 = createPluginBus(p, { autoSubscribe: false });
    const seq2: string[] = [];
    let releaseV1!: () => void;
    let v1Loaded = false;
    let v2Loaded = false;
    const v1: PixelPlugin = {
      name: "shared",
      type: "destination",
      isLoaded: () => v1Loaded,
      async load() {
        seq2.push("v1:load:start");
        await new Promise<void>((r) => { releaseV1 = r; });
        v1Loaded = true;
        seq2.push("v1:load:done");
      },
      unload() {
        v1Loaded = false;
        seq2.push("v1:unload");
      },
      handle() { seq2.push("v1:handle"); },
    };
    const v2: PixelPlugin = {
      name: "shared",
      type: "destination",
      isLoaded: () => v2Loaded,
      load() {
        v2Loaded = true;
        seq2.push("v2:load");
      },
      unload() {
        v2Loaded = false;
        seq2.push("v2:unload");
      },
      handle() { seq2.push("v2:handle"); },
    };

    const regV1 = bus2.register(v1);
    const regV2 = bus2.register(v2);
    releaseV1();
    await Promise.all([regV1, regV2]);
    expect(seq2).toEqual(["v1:load:start", "v1:load:done", "v1:unload", "v2:load"]);
    expect(bus2.list()).toEqual([v2]);
    await bus2.process(p.page());
    expect(seq2).toEqual(["v1:load:start", "v1:load:done", "v1:unload", "v2:load", "v2:handle"]);
    await bus2.destroy();

    // Case 3: destroy() while async load() is pending awaits load() and unloads cleanly (and catches rejected load without calling unload).
    const bus3 = createPluginBus(p, { autoSubscribe: false });
    const seq3: string[] = [];
    let releaseOk!: () => void;
    let rejectBad!: (err: Error) => void;
    let okLoaded = false;
    const okPending: PixelPlugin = {
      name: "ok-pending",
      type: "destination",
      isLoaded: () => okLoaded,
      async load() {
        await new Promise<void>((r) => { releaseOk = r; });
        okLoaded = true;
        seq3.push("ok:loaded");
      },
      unload() {
        okLoaded = false;
        seq3.push("ok:unloaded");
      },
    };
    const badPending: PixelPlugin = {
      name: "bad-pending",
      type: "destination",
      isLoaded: () => false,
      async load() {
        await new Promise<void>((_r, rej) => { rejectBad = rej; });
      },
      unload() {
        seq3.push("bad:unloaded");
      },
    };

    const regOk = bus3.register(okPending);
    const regBad = bus3.register(badPending);
    const destroy3 = bus3.destroy();
    releaseOk();
    rejectBad(new Error("load boom"));
    await destroy3;
    await regOk;
    await expect(regBad).rejects.toThrow("load boom");
    expect(seq3).toEqual(["ok:loaded", "ok:unloaded"]);
    expect(okLoaded).toBe(false);
    expect(bus3.list()).toEqual([]);

    p.destroy();
  });

  it("unloads every plugin, clears state, and unsubscribes in destroy() even when unload() throws, rethrowing single or AggregateError", async () => {
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok" });

    // Multiple unload failures -> all unload() hooks still run, bus clears/unsubscribes, AggregateError thrown.
    const bus = createPluginBus(p);
    const unloaded: string[] = [];
    const handled: string[] = [];
    const err1 = new Error("unload-1 failed");
    const err3 = new Error("unload-3 failed");

    await bus.register({
      name: "p1",
      type: "destination",
      isLoaded: () => true,
      async unload() {
        unloaded.push("p1");
        throw err1;
      },
      handle() { handled.push("p1"); },
    });
    await bus.register({
      name: "p2",
      type: "destination",
      isLoaded: () => true,
      unload() {
        unloaded.push("p2");
      },
      handle() { handled.push("p2"); },
    });
    await bus.register({
      name: "p3",
      type: "destination",
      isLoaded: () => true,
      unload() {
        unloaded.push("p3");
        throw err3;
      },
      handle() { handled.push("p3"); },
    });

    let caught: unknown;
    try {
      await bus.destroy();
    } catch (error) {
      caught = error;
    }

    expect(unloaded).toEqual(["p1", "p2", "p3"]);
    expect(bus.list()).toEqual([]);
    expect(caught).toBeInstanceOf(AggregateError);
    expect((caught as AggregateError).errors).toEqual([err1, err3]);

    // Bus must be unsubscribed and not invoke any plugin on subsequent pixel events.
    p.page();
    await bus.flush();
    expect(handled).toEqual([]);

    // Single unload failure -> siblings still unload and the single error is rethrown directly.
    const busSingle = createPluginBus(p, { autoSubscribe: false });
    const unloadedSingle: string[] = [];
    const singleErr = new Error("only failure");
    await busSingle.register({
      name: "fail-one",
      type: "destination",
      isLoaded: () => true,
      unload() {
        unloadedSingle.push("fail-one");
        throw singleErr;
      },
    });
    await busSingle.register({
      name: "ok-two",
      type: "destination",
      isLoaded: () => true,
      unload() {
        unloadedSingle.push("ok-two");
      },
    });

    await expect(busSingle.destroy()).rejects.toBe(singleErr);
    expect(unloadedSingle).toEqual(["fail-one", "ok-two"]);
    expect(busSingle.list()).toEqual([]);

    p.destroy();
  });

  it("serializes concurrent deregister() and same-name register() so old unload() completes before new load() starts", async () => {
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok" });

    // Case 1: concurrent deregister(name) + re-register(sameInstance) waits for unload() to finish, then runs load().
    const bus1 = createPluginBus(p, { autoSubscribe: false });
    const seq1: string[] = [];
    let releaseUnload1!: () => void;
    let pauseNextUnload = true;
    let sharedResourceActive = false;
    let loaded1 = false;
    const samePlugin: PixelPlugin = {
      name: "shared-sdk",
      type: "destination",
      isLoaded: () => loaded1,
      load() {
        seq1.push("load");
        sharedResourceActive = true;
        loaded1 = true;
      },
      async unload() {
        seq1.push("unload:start");
        if (pauseNextUnload) {
          pauseNextUnload = false;
          await new Promise<void>((r) => { releaseUnload1 = r; });
        }
        sharedResourceActive = false;
        loaded1 = false;
        seq1.push("unload:done");
      },
      handle() {
        seq1.push(`handle:${sharedResourceActive}`);
      },
    };

    await bus1.register(samePlugin);
    expect(seq1).toEqual(["load"]);

    const dereg1 = bus1.deregister("shared-sdk");
    const rereg1 = bus1.register(samePlugin);
    // Replacement/re-registration must NOT start loading while unload() is still pending.
    await Promise.resolve();
    expect(seq1).toEqual(["load", "unload:start"]);

    releaseUnload1();
    await Promise.all([dereg1, rereg1]);
    expect(seq1).toEqual(["load", "unload:start", "unload:done", "load"]);
    expect(sharedResourceActive).toBe(true);
    expect(samePlugin.isLoaded()).toBe(true);
    expect(bus1.list()).toEqual([samePlugin]);

    await bus1.process(p.page());
    expect(seq1).toEqual(["load", "unload:start", "unload:done", "load", "handle:true"]);
    await bus1.destroy();

    // Case 2: concurrent deregister(name) + register(replacement) serializes old unload() before replacement load(),
    // and destroy() during pending unload() prevents a queued replacement from loading.
    const bus2 = createPluginBus(p, { autoSubscribe: false });
    const seq2: string[] = [];
    let releaseOldUnload!: () => void;
    let oldLoaded = true;
    let newLoaded = false;
    const oldPlugin: PixelPlugin = {
      name: "sdk",
      type: "destination",
      isLoaded: () => oldLoaded,
      async unload() {
        seq2.push("old:unload:start");
        await new Promise<void>((r) => { releaseOldUnload = r; });
        oldLoaded = false;
        seq2.push("old:unload:done");
      },
    };
    const replacementPlugin: PixelPlugin = {
      name: "sdk",
      type: "destination",
      isLoaded: () => newLoaded,
      load() {
        newLoaded = true;
        seq2.push("new:load");
      },
      unload() {
        newLoaded = false;
        seq2.push("new:unload");
      },
      handle() {
        seq2.push("new:handle");
      },
    };

    await bus2.register(oldPlugin);
    const deregOld = bus2.deregister("sdk");
    const regNew = bus2.register(replacementPlugin);
    await Promise.resolve();
    expect(seq2).toEqual(["old:unload:start"]);

    releaseOldUnload();
    await Promise.all([deregOld, regNew]);
    expect(seq2).toEqual(["old:unload:start", "old:unload:done", "new:load"]);
    expect(bus2.list()).toEqual([replacementPlugin]);
    await bus2.process(p.page());
    expect(seq2).toEqual(["old:unload:start", "old:unload:done", "new:load", "new:handle"]);

    // Destroy while another deregister() is pending prevents a queued register() from loading.
    const seq3: string[] = [];
    let releaseDereg3!: () => void;
    const bus3 = createPluginBus(p, { autoSubscribe: false });
    await bus3.register({
      name: "sdk",
      type: "destination",
      isLoaded: () => true,
      async unload() {
        seq3.push("a:unload:start");
        await new Promise<void>((r) => { releaseDereg3 = r; });
        seq3.push("a:unload:done");
      },
    });
    const d3 = bus3.deregister("sdk");
    const r3 = bus3.register({
      name: "sdk",
      type: "destination",
      isLoaded: () => false,
      load() {
        seq3.push("b:load:should-not-run");
      },
    });
    const dest3 = bus3.destroy();
    releaseDereg3();
    await Promise.all([d3, r3, dest3]);
    expect(seq3).toEqual(["a:unload:start", "a:unload:done"]);
    expect(bus3.list()).toEqual([]);

    await bus2.destroy();
    p.destroy();
  });

  it("waits for explicit bus.process() pipelines (including autoSubscribe: false) before unloading plugins in destroy()", async () => {
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok" });
    const bus = createPluginBus(p, { autoSubscribe: false });
    const events: string[] = [];
    let releaseBefore!: () => void;
    let beforeEntered!: () => void;
    const entered = new Promise<void>((r) => { beforeEntered = r; });

    await bus.register({
      name: "slow-before",
      type: "before",
      isLoaded: () => true,
      async handle() {
        events.push("before:start");
        beforeEntered();
        await new Promise<void>((r) => { releaseBefore = r; });
        events.push("before:done");
      },
      unload() {
        events.push("before:unload");
      },
    });
    await bus.register({
      name: "dest",
      type: "destination",
      isLoaded: () => true,
      handle() {
        events.push("dest:handle");
      },
      unload() {
        events.push("dest:unload");
      },
    });
    await bus.register({
      name: "after",
      type: "after",
      isLoaded: () => true,
      handle() {
        events.push("after:handle");
      },
      unload() {
        events.push("after:unload");
      },
    });

    const proc = bus.process(p.page());
    await entered;

    const flushed = bus.flush();
    const destroyed = bus.destroy();
    await Promise.resolve();
    // No plugin may be unloaded while the explicit bus.process() call is still running!
    expect(events).toEqual(["before:start"]);

    releaseBefore();
    await Promise.all([proc, flushed, destroyed]);
    expect(events).toEqual([
      "before:start",
      "before:done",
      "dest:handle",
      "after:handle",
      "before:unload",
      "dest:unload",
      "after:unload",
    ]);

    p.destroy();
  });

  it("redacts advertising click_ids when ad_storage is revoked mid-pipeline while preserving ga under analytics consent", async () => {
    history.replaceState({}, "", "/landing?gclid=G_SECRET&fbclid=FB_SECRET");
    const consent = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const p = createPixel({ collector: "/c", consent, transport: async () => "ok" });
    const bus = createPluginBus(p, { autoSubscribe: false });

    let releaseBefore!: () => void;
    let beforeEntered!: () => void;
    const entered = new Promise<void>((r) => { beforeEntered = r; });

    const seenByEnrich: Array<Record<string, string | undefined> | undefined> = [];
    const seenByAnalyticsDest: Array<{ clickIds: Record<string, string | undefined> | undefined; capturedScope: string; capturedAdStorage: string }> = [];
    const seenByAdsDest: string[] = [];
    const seenByAfterNone: Array<Record<string, string | undefined> | undefined> = [];

    await bus.register({
      name: "async-before",
      type: "before",
      isLoaded: () => true,
      async handle() {
        beforeEntered();
        await new Promise<void>((r) => { releaseBefore = r; });
      },
    });
    await bus.register({
      name: "enrich",
      type: "enrichment",
      requiredConsent: "analytics",
      isLoaded: () => true,
      handle(ctx) {
        seenByEnrich.push(ctx.event.context.click_ids ? { ...ctx.event.context.click_ids } : undefined);
      },
    });
    await bus.register({
      name: "analytics-dest",
      type: "destination",
      requiredConsent: "analytics",
      isLoaded: () => true,
      handle(ctx) {
        seenByAnalyticsDest.push({
          clickIds: ctx.event.context.click_ids ? { ...ctx.event.context.click_ids } : undefined,
          capturedScope: ctx.consent.consent_scope,
          capturedAdStorage: ctx.event.consent.ad_storage,
        });
      },
    });
    await bus.register({
      name: "ads-dest",
      type: "destination",
      requiredConsent: "marketing",
      isLoaded: () => true,
      handle() {
        seenByAdsDest.push("ads");
      },
    });
    await bus.register({
      name: "after-none",
      type: "after",
      requiredConsent: "none",
      isLoaded: () => true,
      handle(ctx) {
        seenByAfterNone.push(ctx.event.context.click_ids ? { ...ctx.event.context.click_ids } : undefined);
      },
    });

    // Capture under full marketing consent with gclid + fbclid + fbc + fbp + ga.
    const captured = p.page();
    captured.context.click_ids = { ...captured.context.click_ids, ga: "GA1.1.111.222" };

    const run = bus.process(captured);
    await entered;
    // Revoke marketing (ad_storage -> denied) while keeping analytics granted!
    consent.set({ decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" });
    releaseBefore();
    const res = await run;

    // Enrichment, analytics destination, and after handler only see `{ ga }` — gclid/fbclid/fbc/fbp are stripped!
    expect(seenByEnrich).toEqual([{ ga: "GA1.1.111.222" }]);
    expect(seenByAnalyticsDest).toEqual([
      {
        clickIds: { ga: "GA1.1.111.222" },
        capturedScope: "marketing",
        capturedAdStorage: "granted",
      },
    ]);
    expect(seenByAdsDest).toEqual([]);
    expect(seenByAfterNone).toEqual([{ ga: "GA1.1.111.222" }]);
    expect(res.event.context.click_ids).toEqual({ ga: "GA1.1.111.222" });

    // Original caller event and captured consent snapshot were NOT mutated.
    expect(captured.context.click_ids?.gclid).toBe("G_SECRET");
    expect(captured.context.click_ids?.fbclid).toBe("FB_SECRET");

    // Case 2: when no `ga` is present (or analytics is also revoked), click_ids is completely stripped to undefined.
    seenByAfterNone.length = 0;
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const capturedNoGa = p.page();
    delete capturedNoGa.context.click_ids?.ga;
    let releaseBefore2!: () => void;
    let entered2!: () => void;
    const entered2Promise = new Promise<void>((r) => { entered2 = r; });
    await bus.register({
      name: "async-before",
      type: "before",
      isLoaded: () => true,
      async handle() {
        entered2();
        await new Promise<void>((r) => { releaseBefore2 = r; });
      },
    });
    const run2 = bus.process(capturedNoGa);
    await entered2Promise;
    consent.set({ decided: true, categories: NO_CONSENT, source: "cmp" });
    releaseBefore2();
    const res2 = await run2;
    expect(seenByAfterNone).toEqual([undefined]);
    expect(res2.event.context.click_ids).toBeUndefined();

    await bus.destroy();
    p.destroy();
    history.replaceState({}, "", "/");
  });

  it("defers unload() until active async handle() calls finish during deregister() or replacement, and avoids self-deregistration deadlock", async () => {
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok" });

    // Case 1: deregister() while async handle() is suspended must wait for handle() before calling unload().
    const bus1 = createPluginBus(p, { autoSubscribe: false });
    const seq1: string[] = [];
    let releaseHandle1!: () => void;
    let handleEntered1!: () => void;
    const entered1 = new Promise<void>((r) => { handleEntered1 = r; });

    await bus1.register({
      name: "slow-dest",
      type: "destination",
      isLoaded: () => true,
      async handle() {
        seq1.push("handle:start");
        handleEntered1();
        await new Promise<void>((r) => { releaseHandle1 = r; });
        seq1.push("handle:done");
      },
      unload() {
        seq1.push("unload");
      },
    });

    const proc1 = bus1.process(p.page());
    await entered1;
    const dereg1 = bus1.deregister("slow-dest");
    await Promise.resolve();
    expect(seq1).toEqual(["handle:start"]);
    expect(bus1.list()).toEqual([]);

    releaseHandle1();
    await Promise.all([proc1, dereg1]);
    expect(seq1).toEqual(["handle:start", "handle:done", "unload"]);
    await bus1.destroy();

    // Case 2: same-name replacement while v1.handle() is suspended waits for v1.handle() -> v1.unload() -> v2.load().
    const bus2 = createPluginBus(p, { autoSubscribe: false });
    const seq2: string[] = [];
    let releaseV1Handle!: () => void;
    let v1Entered!: () => void;
    const v1EnteredPromise = new Promise<void>((r) => { v1Entered = r; });

    await bus2.register({
      name: "replaceable",
      type: "destination",
      isLoaded: () => true,
      async handle() {
        seq2.push("v1:handle:start");
        v1Entered();
        await new Promise<void>((r) => { releaseV1Handle = r; });
        seq2.push("v1:handle:done");
      },
      unload() {
        seq2.push("v1:unload");
      },
    });

    const proc2 = bus2.process(p.page());
    await v1EnteredPromise;
    let v2Loaded = false;
    const replace2 = bus2.register({
      name: "replaceable",
      type: "destination",
      isLoaded: () => v2Loaded,
      load() {
        v2Loaded = true;
        seq2.push("v2:load");
      },
    });
    await Promise.resolve();
    expect(seq2).toEqual(["v1:handle:start"]);

    releaseV1Handle();
    await Promise.all([proc2, replace2]);
    expect(seq2).toEqual(["v1:handle:start", "v1:handle:done", "v1:unload", "v2:load"]);
    await bus2.destroy();

    // Case 3: self-deregistration inside handle() resolves cleanly without deadlocking and runs unload() after handle() completes.
    const bus3 = createPluginBus(p, { autoSubscribe: false });
    const seq3: string[] = [];
    let selfLoaded = true;
    await bus3.register({
      name: "self-dereg",
      type: "destination",
      isLoaded: () => selfLoaded,
      async handle() {
        seq3.push("self:handle:start");
        await bus3.deregister("self-dereg");
        seq3.push("self:handle:done");
      },
      async unload() {
        await Promise.resolve();
        selfLoaded = false;
        seq3.push("self:unload");
      },
    });

    await bus3.process(p.page());
    expect(seq3).toEqual(["self:handle:start", "self:handle:done", "self:unload"]);
    expect(selfLoaded).toBe(false);
    expect(bus3.list()).toEqual([]);

    await bus3.destroy();

    // Case 4: async handler suspends BEFORE calling ctx.deregisterSelf() -> zero deadlock, unload runs after handle settles!
    const bus4 = createPluginBus(p, { autoSubscribe: false });
    const seq4: string[] = [];
    let asyncSelfLoaded = true;
    await bus4.register({
      name: "async-self-dereg",
      type: "destination",
      isLoaded: () => asyncSelfLoaded,
      async handle(ctx) {
        seq4.push("async:handle:start");
        await Promise.resolve(); // suspends across microtask, popping activeHandlerStack!
        ctx.deregisterSelf();
        seq4.push("async:handle:done");
      },
      async unload() {
        await Promise.resolve();
        asyncSelfLoaded = false;
        seq4.push("async:unload");
      },
    });
    await bus4.process(p.page());
    expect(seq4).toEqual(["async:handle:start", "async:handle:done", "async:unload"]);
    expect(asyncSelfLoaded).toBe(false);
    expect(bus4.list()).toEqual([]);
    await bus4.destroy();

    // Case 5: async handler suspends BEFORE calling ctx.replaceSelf(v2) -> v1 finishes -> v1 unloads -> v2 loads!
    const bus5 = createPluginBus(p, { autoSubscribe: false });
    const seq5: string[] = [];
    let v2AsyncLoaded = false;
    await bus5.register({
      name: "async-self-replace",
      type: "enrichment",
      isLoaded: () => true,
      async handle(ctx) {
        seq5.push("v1:start");
        await Promise.resolve();
        ctx.replaceSelf({
          name: "async-self-replace",
          type: "enrichment",
          isLoaded: () => v2AsyncLoaded,
          load() {
            v2AsyncLoaded = true;
            seq5.push("v2:load");
          },
        });
        seq5.push("v1:done");
      },
      async unload() {
        await Promise.resolve();
        seq5.push("v1:unload");
      },
    });
    await bus5.process(p.page());
    expect(seq5).toEqual(["v1:start", "v1:done", "v1:unload", "v2:load"]);
    expect(v2AsyncLoaded).toBe(true);
    await bus5.destroy();
    p.destroy();
  });
});
