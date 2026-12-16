import { describe, expect, it } from "vitest";
import { createCmp } from "@archwayai/cmp";
import type { InitConfig } from "@archwayai/cmp";
import { ISO_4217, createPixel } from "@archwayai/pixel";
import type { PixelConfig } from "@archwayai/pixel";
import type { ShopifyConfig } from "@archwayai/pixel/shopify";
import {
  PIXEL_CONFIG_SCHEMA_ID,
  PIXEL_CONFIG_SCHEMA_VERSION,
  ISO_4217_CODES,
  applyPixelConfig,
  canonicalizePixelConfig,
  compileRuntimeConfigs,
  createDefaultPixelConfig,
  diffPixelConfig,
  getPixelConfigJsonSchema,
  mergeConfigOverlay,
  validatePixelConfig,
  type PixelConfigDocument,
} from "../src/index.ts";
import { createInMemoryConfigStore, createPixelConfigHttpHandler } from "../src/http.ts";

function makeSampleConfig(): PixelConfigDocument {
  return canonicalizePixelConfig({
    schema: PIXEL_CONFIG_SCHEMA_ID,
    schema_version: PIXEL_CONFIG_SCHEMA_VERSION,
    resources: {
      pixel: {
        collector: "https://shop.northwind.example/api/collect",
        token: { $secretRef: "env:ARCHWAY_PIXEL_TOKEN" },
        tenantId: "northwind-goods",
        environment: "production",
        debug: false,
        build: "2026.12.16",
        batchSize: 20,
        flushMs: 2000,
        maxQueue: 200,
        sessionMs: 1_800_000,
        cookieDomain: ".northwind.example",
        shopify: {
          enabled: true,
          encode: "engine",
          currency: "USD",
          publishStandard: true,
        },
        ga4: {
          outboundDataLayer: true,
          inboundDataLayerSource: false,
        },
        hydrogen: {
          installAnalyticsBus: true,
          bufferSize: 500,
          shop: {
            channel: "hydrogen",
            shopId: "gid://shopify/Shop/123456789",
            storefrontId: "storefront-01",
          },
        },
        inApp: {
          enabled: true,
          endpoint: "https://shop.northwind.example/api/in-app/eligible",
          customerToken: { $secretRef: "env:ARCHWAY_CUSTOMER_TOKEN" },
        },
        inbox: {
          enabled: false,
          baseUrl: "https://shop.northwind.example",
          feedId: "default",
        },
        customPixels: [
          {
            key: "warehouse-beacon",
            name: "Warehouse Beacon",
            enabled: true,
            permissions: {
              analytics: true,
              marketing: false,
              preferences: false,
              saleOfData: "disabled",
            },
          },
        ],
      },
      cmp: {
        enabled: true,
        policyRevision: "2026-12-v1",
        shop: "northwind-goods.myshopify.com",
        tenant: "northwind-goods",
        defaultRegion: "US-CA",
        regionOverrides: {
          "US-NY": "opt-in",
          AU: { model: "opt-out", locale: "en-AU" },
        },
        shopify: {
          install: true,
          mode: "wrap",
          forward: true,
          headless: {
            headlessStorefront: true,
            checkoutRootDomain: "checkout.northwind.example",
            storefrontRootDomain: "shop.northwind.example",
            storefrontAccessToken: { $secretRef: "custody:shopify_storefront_token" },
          },
        },
        google: {
          enabled: true,
          waitForUpdate: 500,
        },
        cookie: {
          name: "_archway_consent",
          domain: ".northwind.example",
          maxAgeDays: 180,
        },
        publish: {
          tcf: false,
          gpp: false,
        },
        recordConsent: {
          enabled: true,
          endpoint: "https://shop.northwind.example/api/consent",
          loads: false,
        },
        banner: {
          enabled: true,
          reopen: true,
          links: [
            { label: "Privacy Policy", href: "https://shop.northwind.example/policies/privacy-policy" },
            { label: "Cookie Notice", href: "/policies/cookies" },
          ],
          text: {
            title: "Your privacy choices",
            acceptAll: "Accept all",
            rejectAll: "Reject all",
          },
          theme: {
            surface: "#ffffff",
            text: "#141414",
            accent: "#114d48",
            onAccent: "#ffffff",
            radius: "8px",
            font: 'system-ui, -apple-system, "Segoe UI", sans-serif',
            shadow: "0 8px 32px rgb(0 0 0 / 0.18)",
            zIndex: 2147483000,
          },
        },
      },
    },
  });
}

describe("archway.pixel.config.v1 engine", () => {
  it("emits a draft-2020-12 JSON Schema describing all config domains and $secretRef", () => {
    const schema = getPixelConfigJsonSchema();
    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(schema.$id).toContain("archway.pixel.config.v1");
    expect(schema.properties.schema.const).toBe(PIXEL_CONFIG_SCHEMA_ID);
    expect(schema.properties.schema_version.const).toBe(PIXEL_CONFIG_SCHEMA_VERSION);
    expect(schema.$defs.SecretRef.required).toEqual(["$secretRef"]);
  });

  it("canonicalizes deterministically regardless of input object key order", () => {
    const a = makeSampleConfig();
    const b = canonicalizePixelConfig({
      schema_version: a.schema_version,
      schema: a.schema,
      resources: {
        cmp: {
          ...a.resources.cmp,
          regionOverrides: {
            AU: a.resources.cmp.regionOverrides.AU!,
            "US-NY": a.resources.cmp.regionOverrides["US-NY"]!,
          },
        },
        pixel: {
          ...a.resources.pixel,
          ga4: {
            inboundDataLayerSource: a.resources.pixel.ga4.inboundDataLayerSource,
            outboundDataLayer: a.resources.pixel.ga4.outboundDataLayer,
          },
        },
      },
    });
    expect(a.content_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(b.content_sha256).toBe(a.content_sha256);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it("rejects raw secrets anywhere in the config document", () => {
    const base = makeSampleConfig();
    const withRawToken = structuredClone(base) as unknown as Record<string, unknown>;
    ((withRawToken.resources as Record<string, unknown>).pixel as Record<string, unknown>).token = "shpat_1234567890abcdef1234567890";
    const r1 = validatePixelConfig(withRawToken);
    expect(r1.valid).toBe(false);
    expect(r1.issues.some((i) => i.code === "RAW_SECRET_FORBIDDEN")).toBe(true);

    const withJwtInBanner = structuredClone(base);
    withJwtInBanner.resources.cmp.banner.text.description =
      "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturevalue12345";
    const r2 = validatePixelConfig(withJwtInBanner);
    expect(r2.valid).toBe(false);
    expect(r2.issues.some((i) => i.code === "RAW_SECRET_FORBIDDEN")).toBe(true);
  });

  it("enforces semantic rules across pixel, shopify, and cmp domains", () => {
    const bad = makeSampleConfig();
    bad.resources.pixel.batchSize = 150;
    bad.resources.pixel.shopify.currency = "XXX";
    bad.resources.cmp.regionOverrides["INVALID-REGION"] = "opt-in";
    bad.resources.cmp.banner.links.push({ label: "Bad", href: "javascript:alert(1)" });
    bad.resources.cmp.publish.tcf = true;

    const result = validatePixelConfig(bad);
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.path === "resources.pixel.batchSize")).toBe(true);
    expect(result.issues.some((i) => i.path === "resources.pixel.shopify.currency")).toBe(true);
    expect(result.issues.some((i) => i.path.includes("regionOverrides"))).toBe(true);
    expect(result.issues.some((i) => i.code === "UNSAFE_URL_SCHEME")).toBe(true);
    expect(result.warnings.some((w) => w.code === "HOST_INSTALLER_REQUIRED")).toBe(true);
  });

  it("merges environment overlays cleanly and recomputes content_sha256", () => {
    const base = makeSampleConfig();
    const merged = mergeConfigOverlay(base, {
      resources: {
        pixel: {
          collector: "https://staging.northwind.example/api/collect",
          environment: "preview",
          debug: true,
        },
        cmp: {
          cookie: { domain: ".staging.northwind.example" },
        },
      },
    });
    expect(merged.resources.pixel.environment).toBe("preview");
    expect(merged.resources.pixel.debug).toBe(true);
    expect(merged.resources.pixel.tenantId).toBe("northwind-goods");
    expect(merged.resources.cmp.cookie.domain).toBe(".staging.northwind.example");
    expect(merged.resources.cmp.cookie.name).toBe("_archway_consent");
    expect(merged.content_sha256).not.toBe(base.content_sha256);
    expect(validatePixelConfig(merged).valid).toBe(true);
  });

  it("diffs resources with deterministic plan_hash, risk classification, and prune semantics", () => {
    const current = makeSampleConfig();
    expect(diffPixelConfig(current, current).has_changes).toBe(false);

    const desired = structuredClone(current);
    desired.resources.cmp.policyRevision = "2026-12-v2";
    desired.resources.cmp.regionOverrides["US-NY"] = "opt-out";
    delete desired.resources.cmp.regionOverrides.AU;
    desired.resources.pixel.customPixels = [];

    const noPrune = diffPixelConfig(current, desired, { prune: false });
    expect(noPrune.has_changes).toBe(true);
    expect(noPrune.risk.level).toBe("high");
    expect(noPrune.risk.reasons.some((r) => r.includes("policyRevision"))).toBe(true);
    expect(noPrune.risk.reasons.some((r) => r.includes("opt-in to opt-out"))).toBe(true);
    expect(noPrune.changes.some((c) => c.action === "delete")).toBe(false);

    const withPrune = diffPixelConfig(current, desired, { prune: true });
    expect(withPrune.changes.some((c) => c.resource === "cmp.regionOverrides:AU" && c.action === "delete")).toBe(true);
    expect(withPrune.changes.some((c) => c.resource === "pixel.customPixels:warehouse-beacon" && c.action === "delete")).toBe(true);
    expect(withPrune.plan_hash).not.toBe(noPrune.plan_hash);
  });

  it("keeps ISO_4217_CODES synchronized with @archwayai/pixel", () => {
    expect([...ISO_4217_CODES]).toEqual([...ISO_4217]);
  });

  it("applies dry-run by default, enforces plan_hash fencing, and proves lossless round-trip export", () => {
    const initial = createDefaultPixelConfig();
    const desired = makeSampleConfig();
    const planNoPrune = diffPixelConfig(initial, desired, { prune: false });
    const planWithPrune = diffPixelConfig(initial, desired, { prune: true });

    const preview = applyPixelConfig(initial, desired);
    expect(preview.applied).toBe(false);
    expect(preview.dry_run).toBe(true);
    expect(preview.plan.plan_hash).toBe(planNoPrune.plan_hash);
    expect(preview.config.content_sha256).toBe(initial.content_sha256);

    expect(() =>
      applyPixelConfig(initial, desired, {
        dryRun: false,
        expectedPlanHash: "sha256:0000",
      }),
    ).toThrow(/PLAN_HASH_MISMATCH/);

    expect(() =>
      applyPixelConfig(initial, desired, {
        dryRun: false,
        expectedPlanHash: planNoPrune.plan_hash,
        prune: true,
      }),
    ).toThrow(/PLAN_HASH_MISMATCH/);

    const applied = applyPixelConfig(initial, desired, {
      dryRun: false,
      expectedPlanHash: planWithPrune.plan_hash,
      expectedRevision: `sha256:${initial.content_sha256}`,
      prune: true,
    });
    expect(applied.applied).toBe(true);
    expect(applied.rollback_snapshot.content_sha256).toBe(initial.content_sha256);
    expect(applied.config.content_sha256).toBe(desired.content_sha256);

    const reExported = canonicalizePixelConfig(applied.config);
    expect(reExported.content_sha256).toBe(desired.content_sha256);
  });

  it("compiles validated config into real @archwayai/cmp and @archwayai/pixel runtime configs and safe CSS", async () => {
    const doc = makeSampleConfig();
    const compiled = compileRuntimeConfigs(doc, {
      secrets: {
        "env:ARCHWAY_PIXEL_TOKEN": "resolved-test-write-key",
        "custody:shopify_storefront_token": "resolved-storefront-token",
      },
    });

    const pixelCfg: PixelConfig = compiled.pixelConfig;
    const shopifyCfg: ShopifyConfig = compiled.shopifyConfig;
    const cmpCfg: InitConfig = compiled.cmpConfig;

    expect(pixelCfg.collector).toBe("https://shop.northwind.example/api/collect");
    expect(pixelCfg.token).toBe("resolved-test-write-key");
    expect(shopifyCfg.currency).toBe("USD");
    expect(cmpCfg.policyRevision).toBe("2026-12-v1");
    expect(cmpCfg.shopify?.headless?.storefrontAccessToken).toBe("resolved-storefront-token");
    expect(compiled.bannerCss).toContain("--archway-cmp-accent: #114d48;");

    const sent: Array<{ url: string; body: string }> = [];
    const cmp = createCmp({ ...cmpCfg, region: "DE", recordConsent: undefined, google: false }, window);
    expect(cmp.getState().policyRevision).toBe("2026-12-v1");
    expect(cmp.shouldShowBanner()).toBe(true);

    const pixel = createPixel({
      ...pixelCfg,
      transport: async (url, body) => {
        sent.push({ url, body });
        return "ok";
      },
    });
    pixel.page({ name: "Home" });
    await pixel.flush();
    expect(sent.length).toBe(0);

    cmp.acceptAll();
    await pixel.flush();
    expect(sent.length).toBe(1);
    expect(JSON.parse(sent[0]!.body).token).toBe("resolved-test-write-key");

    pixel.destroy();
    cmp.destroy();
  });

  it("rejects CSS injection in banner theme tokens during validation", () => {
    const bad = makeSampleConfig();
    bad.resources.cmp.banner.theme.accent = "#114d48; } body { display: none";
    const res = validatePixelConfig(bad);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === "UNSAFE_CSS_VALUE")).toBe(true);
  });

  it("rejects invalid schema types such as string booleans and invalid overlays instead of resetting to defaults", () => {
    const badTypes = makeSampleConfig() as unknown as Record<string, unknown>;
    const cmp = (badTypes.resources as Record<string, unknown>).cmp as Record<string, unknown>;
    (cmp.google as Record<string, unknown>).enabled = "false";
    (cmp.regionOverrides as Record<string, unknown>).US = { defaults: { marketing: "false" } };
    const typeRes = validatePixelConfig(badTypes);
    expect(typeRes.valid).toBe(false);
    expect(typeRes.issues.some((i) => i.path === "resources.cmp.google.enabled")).toBe(true);
    expect(typeRes.issues.some((i) => i.path === "resources.cmp.regionOverrides.US.defaults.marketing")).toBe(true);

    expect(() => mergeConfigOverlay(makeSampleConfig(), { resources: null })).toThrow(/CONFIG_INVALID/);
  });

  it("flags inherited and pruned regional consent relaxations as high risk and preserves compiled activation flags", () => {
    const base = createDefaultPixelConfig();
    const withGermanyOptOut = structuredClone(base);
    withGermanyOptOut.resources.cmp.regionOverrides.DE = "opt-out";
    const dePlan = diffPixelConfig(base, withGermanyOptOut);
    expect(dePlan.risk.level).toBe("high");
    expect(dePlan.risk.reasons.some((r) => r.includes("DE"))).toBe(true);

    const withNyOptIn = structuredClone(base);
    withNyOptIn.resources.cmp.regionOverrides["US-NY"] = "opt-in";
    const pruneNyPlan = diffPixelConfig(withNyOptIn, base, { prune: true });
    expect(pruneNyPlan.risk.level).toBe("high");
    expect(pruneNyPlan.risk.reasons.some((r) => r.includes("US-NY"))).toBe(true);

    const disabled = makeSampleConfig();
    disabled.resources.cmp.enabled = false;
    disabled.resources.pixel.shopify.enabled = false;
    const compiled = compileRuntimeConfigs(disabled);
    expect(compiled.cmpEnabled).toBe(false);
    expect(compiled.shopifyEnabled).toBe(false);
  });
});

describe("Config-as-Code HTTP API and MCP manifest handler", () => {
  it("serves schema, export with ETag, validate, diff, idempotent apply, and /mcp/manifest", async () => {
    const store = createInMemoryConfigStore(createDefaultPixelConfig());
    const handler = createPixelConfigHttpHandler({ store });

    const schemaRes = await handler({ method: "GET", path: "/v1/config/schema.json" });
    expect(schemaRes.status).toBe(200);
    expect((schemaRes.body as { $id: string }).$id).toContain("archway.pixel.config.v1");

    const expRes = await handler({ method: "GET", path: "/v1/config/export" });
    expect(expRes.status).toBe(200);
    const initialRevision = expRes.headers.etag;
    expect(initialRevision).toMatch(/^sha256:[0-9a-f]{64}$/);

    const desired = makeSampleConfig();
    const diffRes = await handler({
      method: "POST",
      path: "/v1/config/diff",
      body: { config: desired, prune: true },
    });
    expect(diffRes.status).toBe(200);
    const planHash = (diffRes.body as { plan_hash: string }).plan_hash;

    const staleRes = await handler({
      method: "POST",
      path: "/v1/config/apply",
      headers: { "idempotency-key": "idem-stale" },
      body: { config: desired, dry_run: false, expected_revision: "sha256:stale", plan_hash: planHash },
    });
    expect(staleRes.status).toBe(409);

    const dryRes = await handler({
      method: "POST",
      path: "/v1/config/apply",
      body: { config: desired },
    });
    expect(dryRes.status).toBe(200);
    expect((dryRes.body as { applied: boolean; dry_run: boolean }).applied).toBe(false);

    const applyRes = await handler({
      method: "POST",
      path: "/v1/config/apply",
      headers: { "idempotency-key": "idem-apply-1" },
      body: { config: desired, dry_run: false, expected_revision: initialRevision, plan_hash: planHash, prune: true },
    });
    expect(applyRes.status).toBe(200);
    expect((applyRes.body as { applied: boolean }).applied).toBe(true);

    const replayRes = await handler({
      method: "POST",
      path: "/v1/config/apply",
      headers: { "idempotency-key": "idem-apply-1" },
      body: { config: desired, dry_run: false, expected_revision: initialRevision, plan_hash: planHash, prune: true },
    });
    expect(replayRes.status).toBe(200);
    expect((replayRes.body as { idempotent_replay: boolean }).idempotent_replay).toBe(true);

    const manifestRes = await handler({ method: "GET", path: "/mcp/manifest" });
    expect(manifestRes.status).toBe(200);
    const tools = (manifestRes.body as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
    expect(tools).toEqual(
      expect.arrayContaining([
        "pixel_config_schema",
        "pixel_config_export",
        "pixel_config_validate",
        "pixel_config_diff",
        "pixel_config_apply",
        "pixel_config_compile",
        "pixel_permissions_audit",
        "pixel_pack_verify",
      ]),
    );
  });

  it("serializes concurrent HTTP applies atomically and rejects invalid overlays", async () => {
    const base = createDefaultPixelConfig();
    const store = createInMemoryConfigStore(base);
    const handler = createPixelConfigHttpHandler({ store });
    const rev = (await handler({ method: "GET", path: "/v1/config/export" })).headers.etag!;

    const badOverlay = await handler({
      method: "POST",
      path: "/v1/config/validate",
      body: { config: base, overlay: { resources: null } },
    });
    expect(badOverlay.status).toBe(200);
    expect((badOverlay.body as { valid: boolean }).valid).toBe(false);

    const a = makeSampleConfig();
    const b = makeSampleConfig();
    b.resources.pixel.build = "2026.12.17";
    const planA = diffPixelConfig(base, a).plan_hash;
    const planB = diffPixelConfig(base, b).plan_hash;

    const [resA, resB] = await Promise.all([
      handler({
        method: "POST",
        path: "/v1/config/apply",
        headers: { "idempotency-key": "concurrent-a" },
        body: { config: a, dry_run: false, expected_revision: rev, plan_hash: planA },
      }),
      handler({
        method: "POST",
        path: "/v1/config/apply",
        headers: { "idempotency-key": "concurrent-b" },
        body: { config: b, dry_run: false, expected_revision: rev, plan_hash: planB },
      }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 409]);
  });
});
