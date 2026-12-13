import { afterEach, describe, expect, it, vi } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent, NO_CONSENT, staticConsent } from "../src/index.ts";
import { createInAppEvaluator, createInboxClient } from "../src/in-app.ts";
import type { ArchwayEvent } from "../src/index.ts";

describe("Triggered Ephemeral In-App evaluator", () => {
  it("prefetches once, evaluates triggers locally with priority/glob/cooldown/cap, and emits canonical messaging events", async () => {
    let clock = 1_700_000_000_000;
    history.replaceState({}, "", "/products/stoneware-bowl");
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok", now: () => clock });
    const emitted: ArchwayEvent[] = [];
    p.subscribe("all_events", (e) => emitted.push(e));

    const displayed: string[] = [];
    let fetches = 0;
    const evaluator = createInAppEvaluator({
      pixel: p,
      endpoint: "/v1/in-app/eligible",
      now: () => clock,
      fetchImpl: (async (_url, init) => {
        fetches += 1;
        expect((init?.headers as Record<string, string>)["x-archway-cid"]).toBe(p.clientId);
        return new Response(JSON.stringify({
          campaigns: [
            {
              campaignId: "cmp_low",
              name: "Low Priority",
              priority: 50,
              triggerRule: { eventName: "product_viewed", urlGlob: "/products/*" },
              elements: [],
              minTriggerIntervalSec: 60,
              maxImpressions: 2,
            },
            {
              campaignId: "cmp_high",
              name: "VIP Welcome",
              priority: 10,
              triggerRule: { eventName: "product_viewed", urlGlob: "/products/*" },
              elements: [{ type: "heading", text: "15% off" }],
              minTriggerIntervalSec: 60,
              maxImpressions: 1,
            },
          ],
        }), { status: 200 });
      }) as typeof fetch,
      onDisplay: (c) => displayed.push(c.campaignId),
    });

    await evaluator.refresh();
    expect(fetches).toBe(1);

    // First product_viewed triggers highest priority campaign locally (zero extra fetches).
    p.track("product_viewed", { product: { product_id: "p1" }, currency: "USD" });
    expect(displayed).toEqual(["cmp_high"]);
    expect(fetches).toBe(1);

    // Second product_viewed hits cmp_high maxImpressions=1, so cmp_low displays next.
    p.track("product_viewed", { product: { product_id: "p2" }, currency: "USD" });
    expect(displayed).toEqual(["cmp_high", "cmp_low"]);

    // Within cooldown (30s < 60s), cmp_low does not re-trigger.
    clock += 30_000;
    p.track("product_viewed", { product: { product_id: "p3" }, currency: "USD" });
    expect(displayed).toEqual(["cmp_high", "cmp_low"]);

    // After cooldown (65s), cmp_low triggers a 2nd time.
    clock += 35_000;
    p.track("product_viewed", { product: { product_id: "p4" }, currency: "USD" });
    expect(displayed).toEqual(["cmp_high", "cmp_low", "cmp_low"]);

    evaluator.recordImpression("cmp_high");
    evaluator.recordClick("cmp_high", "https://shop.example/vip");
    evaluator.recordDismiss("cmp_high", "closed");
    expect(emitted.slice(-3).map((e) => e.event_name)).toEqual(["message_impression", "message_clicked", "message_dismissed"]);

    evaluator.destroy();
    p.destroy();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gates refresh() on analytics consent and retries automatically once analytics consent is granted", async () => {
    const consent = manualConsent({ decided: false, categories: NO_CONSENT, source: "unknown" });
    const p = createPixel({ collector: "/c", consent, transport: async () => "ok" });
    let fetches = 0;
    const evaluator = createInAppEvaluator({
      pixel: p,
      endpoint: "/v1/in-app/eligible",
      customerToken: "signed.token.secret",
      fetchImpl: (async () => {
        fetches += 1;
        return new Response(JSON.stringify({
          campaigns: [
            {
              campaignId: "cmp_after_consent",
              name: "Welcome",
              priority: 10,
              triggerRule: { eventName: "product_viewed" },
              elements: [],
              minTriggerIntervalSec: 0,
              maxImpressions: 1,
            },
          ],
        }), { status: 200 });
      }) as typeof fetch,
      onDisplay: () => {},
    });

    // While consent is unknown, NOTHING may leave the browser.
    expect(await evaluator.refresh()).toEqual([]);
    expect(fetches).toBe(0);

    // While consent is explicitly denied, NOTHING may leave the browser.
    consent.set({ decided: true, categories: NO_CONSENT, source: "cmp" });
    expect(await evaluator.refresh()).toEqual([]);
    expect(fetches).toBe(0);

    // Once analytics consent is granted, the deferred refresh runs automatically.
    consent.set({ decided: true, categories: { ...NO_CONSENT, analytics: true }, source: "cmp" });
    await vi.waitFor(() => {
      expect(fetches).toBe(1);
      expect(evaluator.getEligible().map((c) => c.campaignId)).toEqual(["cmp_after_consent"]);
    });

    evaluator.destroy();
    p.destroy();
  });

  it("honors triggerRule.delaySec, defers frequency-cap consumption, and cancels pending deliveries on destroy or consent withdrawal", async () => {
    vi.useFakeTimers();
    const consent = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const p = createPixel({ collector: "/c", consent, transport: async () => "ok" });
    const displayed: string[] = [];

    const evaluator = createInAppEvaluator({
      pixel: p,
      endpoint: "/v1/in-app/eligible",
      fetchImpl: (async () => new Response(JSON.stringify({
        campaigns: [
          {
            campaignId: "cmp_delayed",
            name: "Delayed Offer",
            priority: 10,
            triggerRule: { eventName: "product_viewed", delaySec: 30 },
            elements: [],
            minTriggerIntervalSec: 60,
            maxImpressions: 1,
          },
        ],
      }), { status: 200 })) as typeof fetch,
      onDisplay: (c) => displayed.push(c.campaignId),
    });

    await evaluator.refresh();

    // Trigger twice rapidly: neither displays immediately; cap is checked at display time so it fires at most once.
    p.track("product_viewed", { product: { product_id: "p1" }, currency: "USD" });
    p.track("product_viewed", { product: { product_id: "p2" }, currency: "USD" });
    expect(displayed).toEqual([]);

    vi.advanceTimersByTime(29_999);
    expect(displayed).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(displayed).toEqual(["cmp_delayed"]);

    // Advance further: second queued timer sees maxImpressions=1 already consumed and does not double-display.
    vi.advanceTimersByTime(60_000);
    expect(displayed).toEqual(["cmp_delayed"]);
    evaluator.destroy();

    // Case 2: consent withdrawal before delay expires cancels delivery and does NOT consume frequency cap.
    const displayed2: string[] = [];
    const evaluator2 = createInAppEvaluator({
      pixel: p,
      endpoint: "/v1/in-app/eligible",
      fetchImpl: (async () => new Response(JSON.stringify({
        campaigns: [
          {
            campaignId: "cmp_cancel_consent",
            name: "Consent-Gated Delayed",
            priority: 10,
            triggerRule: { eventName: "product_viewed", delaySec: 30 },
            elements: [],
            minTriggerIntervalSec: 60,
            maxImpressions: 1,
          },
        ],
      }), { status: 200 })) as typeof fetch,
      onDisplay: (c) => displayed2.push(c.campaignId),
    });

    await evaluator2.refresh();
    p.track("product_viewed", { product: { product_id: "p3" }, currency: "USD" });
    vi.advanceTimersByTime(10_000);
    // Withdraw consent, then even re-grant before 30s: the pre-withdrawal delivery must stay cancelled!
    consent.set({ decided: true, categories: NO_CONSENT, source: "cmp" });
    vi.advanceTimersByTime(5_000);
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(displayed2).toEqual([]);

    // Because frequency cap was NOT consumed by the cancelled trigger, a fresh post-grant trigger can still display after 30s.
    p.track("product_viewed", { product: { product_id: "p4" }, currency: "USD" });
    vi.advanceTimersByTime(30_000);
    expect(displayed2).toEqual(["cmp_cancel_consent"]);
    evaluator2.destroy();

    // Case 3: destroy() cancels pending delayed deliveries.
    const displayed3: string[] = [];
    const evaluator3 = createInAppEvaluator({
      pixel: p,
      endpoint: "/v1/in-app/eligible",
      fetchImpl: (async () => new Response(JSON.stringify({
        campaigns: [
          {
            campaignId: "cmp_cancel_destroy",
            name: "Destroy-Cancelled",
            priority: 10,
            triggerRule: { eventName: "product_viewed", delaySec: 30 },
            elements: [],
            minTriggerIntervalSec: 0,
            maxImpressions: 1,
          },
        ],
      }), { status: 200 })) as typeof fetch,
      onDisplay: (c) => displayed3.push(c.campaignId),
    });

    await evaluator3.refresh();
    p.track("product_viewed", { product: { product_id: "p5" }, currency: "USD" });
    vi.advanceTimersByTime(15_000);
    evaluator3.destroy();
    vi.advanceTimersByTime(30_000);
    expect(displayed3).toEqual([]);

    p.destroy();
  });

  it("never displays a campaign with maxImpressions: 0", async () => {
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok" });
    const displayed: string[] = [];
    const evaluator = createInAppEvaluator({
      pixel: p,
      endpoint: "/v1/in-app/eligible",
      fetchImpl: (async () => new Response(JSON.stringify({
        campaigns: [
          {
            campaignId: "cmp_zero",
            name: "Zero Cap",
            priority: 1,
            triggerRule: { eventName: "product_viewed" },
            elements: [],
            minTriggerIntervalSec: 0,
            maxImpressions: 0,
          },
          {
            campaignId: "cmp_one",
            name: "One Cap",
            priority: 10,
            triggerRule: { eventName: "product_viewed" },
            elements: [],
            minTriggerIntervalSec: 0,
            maxImpressions: 1,
          },
        ],
      }), { status: 200 })) as typeof fetch,
      onDisplay: (c) => displayed.push(c.campaignId),
    });

    await evaluator.refresh();
    p.track("product_viewed", { product: { product_id: "p1" }, currency: "USD" });
    p.track("product_viewed", { product: { product_id: "p2" }, currency: "USD" });
    expect(displayed).toEqual(["cmp_one"]);

    evaluator.destroy();
    p.destroy();
  });

  it("preserves scheduled delayed campaigns across marketing-only and preferences-only consent changes, cancelling only when analytics closes", async () => {
    vi.useFakeTimers();
    const consent = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const p = createPixel({ collector: "/c", consent, transport: async () => "ok" });
    const displayed: string[] = [];

    const evaluator = createInAppEvaluator({
      pixel: p,
      endpoint: "/v1/in-app/eligible",
      consentSource: consent,
      fetchImpl: (async () => new Response(JSON.stringify({
        campaigns: [
          {
            campaignId: "cmp_delayed_unrelated",
            name: "Delayed Campaign",
            priority: 10,
            triggerRule: { eventName: "product_viewed", delaySec: 30 },
            elements: [],
            minTriggerIntervalSec: 0,
            maxImpressions: 2,
          },
        ],
      }), { status: 200 })) as typeof fetch,
      onDisplay: (c) => displayed.push(c.campaignId),
    });

    await evaluator.refresh();
    p.track("product_viewed", { product: { product_id: "p1" }, currency: "USD" });

    // Unrelated marketing-only and preferences-only changes must NOT cancel the pending timer.
    vi.advanceTimersByTime(10_000);
    consent.set({ decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" });
    document.dispatchEvent(new Event("visitorConsentCollected"));
    vi.advanceTimersByTime(10_000);
    consent.set({ decided: true, categories: { ...ALL_CONSENT, marketing: false, preferences: false }, source: "cmp" });
    document.dispatchEvent(new Event("archway:consent"));
    vi.advanceTimersByTime(10_000);
    expect(displayed).toEqual(["cmp_delayed_unrelated"]);

    // Closing analytics consent DOES cancel a newly scheduled timer, even if re-granted with different non-analytics categories.
    p.track("product_viewed", { product: { product_id: "p2" }, currency: "USD" });
    vi.advanceTimersByTime(10_000);
    consent.set({ decided: true, categories: NO_CONSENT, source: "cmp" });
    vi.advanceTimersByTime(5_000);
    consent.set({ decided: true, categories: { ...NO_CONSENT, analytics: true }, source: "cmp" });
    vi.advanceTimersByTime(30_000);
    expect(displayed).toEqual(["cmp_delayed_unrelated"]);

    evaluator.destroy();
    p.destroy();
  });

  it("retries initial refresh on consent regrant after withdrawal interrupts an in-flight refresh and discards the stale response", async () => {
    const consent = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const p = createPixel({ collector: "/c", consent, transport: async () => "ok" });

    const pendingResponses: Array<(res: Response) => void> = [];
    const evaluator = createInAppEvaluator({
      pixel: p,
      endpoint: "/v1/in-app/eligible",
      consentSource: consent,
      fetchImpl: (async () => await new Promise<Response>((resolve) => {
        pendingResponses.push(resolve);
      })) as typeof fetch,
      onDisplay: () => {},
    });

    // Case 1: analytics withdrawn while initial refresh (eligible.length === 0) is still pending, then re-granted BEFORE stale response resolves.
    const initialRefresh = evaluator.refresh();
    expect(pendingResponses).toHaveLength(1);
    expect(evaluator.getEligible()).toEqual([]);

    consent.set({ decided: true, categories: NO_CONSENT, source: "cmp" });
    consent.set({ decided: true, categories: { ...NO_CONSENT, analytics: true }, source: "cmp" });

    // Re-grant immediately triggers a fresh retry request.
    expect(pendingResponses).toHaveLength(2);

    // Resolving the stale first response must NOT populate eligible.
    pendingResponses[0]!(new Response(JSON.stringify({
      campaigns: [
        { campaignId: "cmp_stale", name: "Stale", priority: 1, triggerRule: { eventName: "product_viewed" }, elements: [], minTriggerIntervalSec: 0, maxImpressions: 1 },
      ],
    }), { status: 200 }));
    await initialRefresh;
    expect(evaluator.getEligible()).toEqual([]);

    // Resolving the fresh retry populates eligible cleanly.
    pendingResponses[1]!(new Response(JSON.stringify({
      campaigns: [
        { campaignId: "cmp_fresh", name: "Fresh", priority: 1, triggerRule: { eventName: "product_viewed" }, elements: [], minTriggerIntervalSec: 0, maxImpressions: 1 },
      ],
    }), { status: 200 }));
    await vi.waitFor(() => {
      expect(evaluator.getEligible().map((c) => c.campaignId)).toEqual(["cmp_fresh"]);
    });

    evaluator.destroy();

    // Case 2: even without passing consentSource, if the stale initial response arrives while withdrawn, re-granting retries automatically.
    const pendingResponses2: Array<(res: Response) => void> = [];
    const evaluator2 = createInAppEvaluator({
      pixel: p,
      endpoint: "/v1/in-app/eligible",
      fetchImpl: (async () => await new Promise<Response>((resolve) => {
        pendingResponses2.push(resolve);
      })) as typeof fetch,
      onDisplay: () => {},
    });

    const initial2 = evaluator2.refresh();
    expect(pendingResponses2).toHaveLength(1);
    consent.set({ decided: true, categories: NO_CONSENT, source: "cmp" });
    pendingResponses2[0]!(new Response(JSON.stringify({
      campaigns: [
        { campaignId: "cmp_discarded", name: "Discarded", priority: 1, triggerRule: { eventName: "product_viewed" }, elements: [], minTriggerIntervalSec: 0, maxImpressions: 1 },
      ],
    }), { status: 200 }));
    await initial2;
    expect(evaluator2.getEligible()).toEqual([]);

    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    expect(pendingResponses2).toHaveLength(2);
    pendingResponses2[1]!(new Response(JSON.stringify({
      campaigns: [
        { campaignId: "cmp_retried", name: "Retried", priority: 1, triggerRule: { eventName: "product_viewed" }, elements: [], minTriggerIntervalSec: 0, maxImpressions: 1 },
      ],
    }), { status: 200 }));
    await vi.waitFor(() => {
      expect(evaluator2.getEligible().map((c) => c.campaignId)).toEqual(["cmp_retried"]);
    });

    evaluator2.destroy();
    p.destroy();
  });

  it("cancels delayed campaigns on manualConsent withdrawal even without passing consentSource and when regranted with different marketing/preferences", async () => {
    vi.useFakeTimers();
    const consentA = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const consentB = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const pixelA = createPixel({ collector: "/c", consent: consentA, transport: async () => "ok" });
    const pixelB = createPixel({ collector: "/c", consent: consentB, transport: async () => "ok" });
    const displayedA: string[] = [];
    const displayedB: string[] = [];

    const makeCampaignFetch = (id: string) =>
      (async () => new Response(JSON.stringify({
        campaigns: [
          {
            campaignId: id,
            name: id,
            priority: 10,
            triggerRule: { eventName: "product_viewed", delaySec: 30 },
            elements: [],
            minTriggerIntervalSec: 0,
            maxImpressions: 2,
          },
        ],
      }), { status: 200 })) as typeof fetch;

    // Intentionally omit `consentSource` on both evaluators!
    const evalA = createInAppEvaluator({
      pixel: pixelA,
      endpoint: "/v1/in-app/eligible",
      fetchImpl: makeCampaignFetch("cmp_a"),
      onDisplay: (c) => displayedA.push(c.campaignId),
    });
    const evalB = createInAppEvaluator({
      pixel: pixelB,
      endpoint: "/v1/in-app/eligible",
      fetchImpl: makeCampaignFetch("cmp_b"),
      onDisplay: (c) => displayedB.push(c.campaignId),
    });

    await evalA.refresh();
    await evalB.refresh();
    pixelA.track("product_viewed", { product: { product_id: "p1" }, currency: "USD" });
    pixelB.track("product_viewed", { product: { product_id: "p2" }, currency: "USD" });

    // Withdraw analytics on pixelA and immediately re-grant with DIFFERENT marketing/preferences (no marketing, no preferences).
    vi.advanceTimersByTime(10_000);
    consentA.set({ decided: true, categories: NO_CONSENT, source: "cmp" });
    consentA.set({ decided: true, categories: { ...NO_CONSENT, analytics: true }, source: "cmp" });

    // Unrelated marketing-only update on pixelB must NOT cancel pixelB's timer, and pixelA's withdrawal must not affect pixelB.
    consentB.set({ decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" });

    await vi.advanceTimersByTimeAsync(25_000);
    expect(displayedA).toEqual([]);
    expect(displayedB).toEqual(["cmp_b"]);

    evalA.destroy();
    evalB.destroy();
    pixelA.destroy();
    pixelB.destroy();
  });

  it("uses the latest post-refresh campaign payload and caps when a delayed trigger fires", async () => {
    vi.useFakeTimers();
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok" });
    const displayed: Array<{ campaignId: string; name: string; elements: readonly Record<string, unknown>[] }> = [];

    let version = 1;
    const evaluator = createInAppEvaluator({
      pixel: p,
      endpoint: "/v1/in-app/eligible",
      fetchImpl: (async () => {
        if (version === 1) {
          return new Response(JSON.stringify({
            campaigns: [
              {
                campaignId: "cmp_refreshable",
                name: "Old Copy",
                priority: 10,
                triggerRule: { eventName: "product_viewed", delaySec: 30 },
                elements: [{ type: "heading", text: "Old 10% off" }],
                minTriggerIntervalSec: 0,
                maxImpressions: 2,
              },
            ],
          }), { status: 200 });
        }
        if (version === 2) {
          return new Response(JSON.stringify({
            campaigns: [
              {
                campaignId: "cmp_refreshable",
                name: "Fresh Copy",
                priority: 10,
                triggerRule: { eventName: "product_viewed", delaySec: 30 },
                elements: [{ type: "heading", text: "Fresh 20% off" }],
                minTriggerIntervalSec: 0,
                maxImpressions: 2,
              },
            ],
          }), { status: 200 });
        }
        return new Response(JSON.stringify({
          campaigns: [
            {
              campaignId: "cmp_refreshable",
              name: "Capped Copy",
              priority: 10,
              triggerRule: { eventName: "product_viewed", delaySec: 30 },
              elements: [{ type: "heading", text: "Disabled" }],
              minTriggerIntervalSec: 0,
              maxImpressions: 0,
            },
          ],
        }), { status: 200 });
      }) as typeof fetch,
      onDisplay: (c) => displayed.push({ campaignId: c.campaignId, name: c.name, elements: c.elements }),
    });

    await evaluator.refresh();
    p.track("product_viewed", { product: { product_id: "p1" }, currency: "USD" });

    // Refresh mid-delay with updated copy: firing at 30s must display the fresh campaign object.
    vi.advanceTimersByTime(10_000);
    version = 2;
    await evaluator.refresh();
    vi.advanceTimersByTime(20_000);
    expect(displayed).toEqual([
      { campaignId: "cmp_refreshable", name: "Fresh Copy", elements: [{ type: "heading", text: "Fresh 20% off" }] },
    ]);

    // Trigger again, then refresh with tightened maxImpressions: 0 mid-delay -> must NOT display.
    p.track("product_viewed", { product: { product_id: "p2" }, currency: "USD" });
    vi.advanceTimersByTime(10_000);
    version = 3;
    await evaluator.refresh();
    vi.advanceTimersByTime(20_000);
    expect(displayed).toHaveLength(1);

    evaluator.destroy();
    p.destroy();
  });
});

describe("Persistent Bell Notification Feed client", () => {
  it("authenticates with Signed Customer Token and updates reactive unread/unseen counts across transitions", async () => {
    const calls: string[] = [];
    const client = createInboxClient({
      baseUrl: "https://connections.example",
      customerToken: "signed.jwt.token",
      fetchImpl: (async (url, init) => {
        const u = String(url);
        expect((init?.headers as Record<string, string>).authorization).toBe("Bearer signed.jwt.token");
        calls.push(`${init?.method} ${u}`);
        if (init?.method === "GET") {
          return new Response(JSON.stringify({
            items: [
              { messageId: "m1", feedId: "default", sourceModule: "campaigns", payload: { title: "10% off" }, actionUrl: "/cart", priority: 10, seenAt: null, readAt: null, interactedAt: null, archivedAt: null, createdAt: "2026-12-11T12:00:00Z" },
              { messageId: "m2", feedId: "default", sourceModule: "commerce", payload: { title: "Order shipped" }, actionUrl: "/orders/1", priority: 20, seenAt: "2026-12-11T12:01:00Z", readAt: null, interactedAt: null, archivedAt: null, createdAt: "2026-12-11T12:00:00Z" },
            ],
            metadata: { total_count: 2, unread_count: 2, unseen_count: 1 },
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    const snapshots: number[] = [];
    const off = client.subscribe((s) => snapshots.push(s.metadata.unread_count));

    await client.fetch();
    expect(client.getSnapshot().metadata).toEqual({ total_count: 2, unread_count: 2, unseen_count: 1 });

    await client.markSeen("m1");
    expect(client.getSnapshot().metadata).toEqual({ total_count: 2, unread_count: 2, unseen_count: 0 });

    await client.markRead("m1");
    expect(client.getSnapshot().metadata).toEqual({ total_count: 2, unread_count: 1, unseen_count: 0 });

    await client.markInteracted("m1");
    await client.archive("m1");
    expect(client.getSnapshot().metadata).toEqual({ total_count: 1, unread_count: 1, unseen_count: 0 });

    await client.markAllRead();
    expect(client.getSnapshot().metadata).toEqual({ total_count: 1, unread_count: 0, unseen_count: 0 });
    expect(snapshots).toEqual([2, 2, 1, 1, 1, 0]);
    expect(calls).toHaveLength(6);
    off();
  });

  it("retains the active status filter across markRead, markSeen, and markAllRead", async () => {
    const msg = (id: string, overrides: Record<string, unknown> = {}) => ({
      messageId: id,
      feedId: "default",
      sourceModule: "campaigns",
      payload: { title: id },
      actionUrl: null,
      priority: 10,
      seenAt: null,
      readAt: null,
      interactedAt: null,
      archivedAt: null,
      createdAt: "2026-12-11T12:00:00Z",
      ...overrides,
    });

    const client = createInboxClient({
      baseUrl: "https://connections.example",
      customerToken: "signed.jwt.token",
      fetchImpl: (async (url, init) => {
        const u = String(url);
        if (init?.method === "GET" && u.includes("status=unread")) {
          return new Response(JSON.stringify({
            items: [msg("m1"), msg("m2", { seenAt: "2026-12-11T12:01:00Z" })],
            metadata: { total_count: 3, unread_count: 2, unseen_count: 1 },
          }), { status: 200 });
        }
        if (init?.method === "GET" && u.includes("status=unseen")) {
          return new Response(JSON.stringify({
            items: [msg("m1")],
            metadata: { total_count: 3, unread_count: 2, unseen_count: 1 },
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    // Filtered by "unread": markRead removes m1 from snapshot.items while preserving total_count=3.
    await client.fetch("unread");
    await client.markRead("m1");
    expect(client.getSnapshot().items.map((m) => m.messageId)).toEqual(["m2"]);
    expect(client.getSnapshot().metadata).toEqual({ total_count: 3, unread_count: 1, unseen_count: 0 });

    await client.markAllRead();
    expect(client.getSnapshot().items).toEqual([]);
    expect(client.getSnapshot().metadata).toEqual({ total_count: 3, unread_count: 0, unseen_count: 0 });

    // Filtered by "unseen": markSeen removes m1 from snapshot.items.
    await client.fetch("unseen");
    await client.markSeen("m1");
    expect(client.getSnapshot().items).toEqual([]);
    expect(client.getSnapshot().metadata).toEqual({ total_count: 3, unread_count: 2, unseen_count: 0 });
  });

  it("ignores stale in-flight fetch responses after newer mutations or overlapping fetches", async () => {
    const baseMsg = {
      messageId: "m1",
      feedId: "default",
      sourceModule: "campaigns",
      payload: { title: "Offer" },
      actionUrl: null,
      priority: 10,
      seenAt: null,
      readAt: null,
      interactedAt: null,
      archivedAt: null,
      createdAt: "2026-12-11T12:00:00Z",
    };

    const pendingGets: Array<(res: Response) => void> = [];
    const client = createInboxClient({
      baseUrl: "https://connections.example",
      customerToken: "signed.jwt.token",
      fetchImpl: (async (url, init) => {
        if (init?.method === "GET") {
          const u = String(url);
          if (u.includes("status=all")) {
            return await new Promise<Response>((resolve) => {
              pendingGets.push(resolve);
            });
          }
          // status=unread resolves immediately
          return new Response(JSON.stringify({
            items: [{ ...baseMsg, messageId: "m2" }],
            metadata: { total_count: 2, unread_count: 1, unseen_count: 1 },
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    // Seed initial snapshot with m1 unread.
    const initial = client.fetch("all");
    pendingGets.shift()!(new Response(JSON.stringify({
      items: [baseMsg],
      metadata: { total_count: 1, unread_count: 1, unseen_count: 1 },
    }), { status: 200 }));
    await initial;

    // Race 1: stale in-flight fetch("all") resolves AFTER markRead("m1") commits locally.
    const staleFetch = client.fetch("all");
    await client.markRead("m1");
    expect(client.getSnapshot().items[0]?.readAt).not.toBeNull();
    expect(client.getSnapshot().metadata.unread_count).toBe(0);

    let notificationsAfterMarkRead = 0;
    const off = client.subscribe(() => { notificationsAfterMarkRead += 1; });
    pendingGets.shift()!(new Response(JSON.stringify({
      items: [baseMsg], // stale unread snapshot from before markRead
      metadata: { total_count: 1, unread_count: 1, unseen_count: 1 },
    }), { status: 200 }));
    const staleResult = await staleFetch;
    expect(staleResult.items[0]?.readAt).not.toBeNull();
    expect(client.getSnapshot().items[0]?.readAt).not.toBeNull();
    expect(client.getSnapshot().metadata.unread_count).toBe(0);
    expect(notificationsAfterMarkRead).toBe(0);
    off();

    // Race 2: overlapping fetch("all") (slow) vs fetch("unread") (fast) must not revert status view or items.
    const slowAll = client.fetch("all");
    const fastUnread = await client.fetch("unread");
    expect(fastUnread.items.map((m) => m.messageId)).toEqual(["m2"]);

    pendingGets.shift()!(new Response(JSON.stringify({
      items: [baseMsg],
      metadata: { total_count: 1, unread_count: 1, unseen_count: 1 },
    }), { status: 200 }));
    await slowAll;

    expect(client.getSnapshot().items.map((m) => m.messageId)).toEqual(["m2"]);
    // Subsequent markRead still applies the "unread" filter (proving activeStatus was NOT reverted to "all").
    await client.markRead("m2");
    expect(client.getSnapshot().items).toEqual([]);
  });

  it("tracks known item state after filtered removal and refreshes authoritative metadata for items absent from known state", async () => {
    const msg = (id: string, overrides: Record<string, unknown> = {}) => ({
      messageId: id,
      feedId: "default",
      sourceModule: "campaigns",
      payload: { title: id },
      actionUrl: null,
      priority: 10,
      seenAt: null,
      readAt: null,
      interactedAt: null,
      archivedAt: null,
      createdAt: "2026-12-11T12:00:00Z",
      ...overrides,
    });

    let getCount = 0;
    let serverMeta = { total_count: 3, unread_count: 2, unseen_count: 1 };
    const client = createInboxClient({
      baseUrl: "https://connections.example",
      customerToken: "signed.jwt.token",
      fetchImpl: (async (url, init) => {
        const u = String(url);
        if (init?.method === "GET") {
          getCount += 1;
          return new Response(JSON.stringify({
            items: getCount === 1 ? [msg("m1")] : [],
            metadata: serverMeta,
          }), { status: 200 });
        }
        if (u.endsWith("/m_absent/read")) {
          serverMeta = { total_count: 2, unread_count: 0, unseen_count: 0 };
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    // Fetch filtered "unseen" view: m1 is the only item returned.
    await client.fetch("unseen");
    expect(getCount).toBe(1);
    expect(client.getSnapshot().metadata).toEqual({ total_count: 3, unread_count: 2, unseen_count: 1 });

    // markSeen removes m1 from filtered snapshot.items, but retains m1 in knownItemsById.
    await client.markSeen("m1");
    expect(client.getSnapshot().items).toEqual([]);
    expect(client.getSnapshot().metadata).toEqual({ total_count: 3, unread_count: 2, unseen_count: 0 });

    // Subsequent markRead("m1") still decrements unread_count accurately with no extra GET.
    await client.markRead("m1");
    expect(client.getSnapshot().metadata).toEqual({ total_count: 3, unread_count: 1, unseen_count: 0 });
    expect(getCount).toBe(1);

    // Subsequent archive("m1") decrements total_count (without double-decrementing unread_count), and repeat archive is idempotent.
    await client.archive("m1");
    expect(client.getSnapshot().metadata).toEqual({ total_count: 2, unread_count: 1, unseen_count: 0 });
    await client.archive("m1");
    expect(client.getSnapshot().metadata).toEqual({ total_count: 2, unread_count: 1, unseen_count: 0 });
    expect(getCount).toBe(1);

    // Mutating an item truly absent from knownItemsById refreshes authoritative metadata from the server.
    await client.markRead("m_absent");
    expect(getCount).toBe(2);
    expect(client.getSnapshot().metadata).toEqual({ total_count: 2, unread_count: 0, unseen_count: 0 });
  });
});
