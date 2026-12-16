import { createHash } from "node:crypto";
import {
  SECRET_REF_PATTERN,
  isPlainObject,
  isSecretRefObject,
  isValidSecretRef,
  resolveSecretRef,
  scanValueForRawSecrets,
  type SecretRef,
} from "./secrets.ts";

export const PACKAGE_VERSION = "0.1.0";
export const PIXEL_CONFIG_SCHEMA_ID = "archway.pixel.config.v1";
export const PIXEL_CONFIG_SCHEMA_VERSION = "1";
export const PIXEL_CONFIG_SCHEMA_URI = "https://schemas.archwayai.com/config/archway.pixel.config.v1.json";

export const ISO_4217_CODES: readonly string[] = (
  "AEDAFNALLAMDANGAOAARSAUDAWGAZNBAMBBDBDTBGNBHDBIFBMDBNDBOBBRLBSDBTNBWPBYNBYR" +
  "BZDCADCDFCHFCLPCNYCOPCRCCUPCVECZKDJFDKKDOPDZDEGPERNETBEURFJDFKPGBPGELGHSGIP" +
  "GMDGNFGTQGYDHKDHNLHRKHTGHUFIDRILSINRIQDIRRISKJMDJODJPYKESKGSKHRKMFKPWKRWKWD" +
  "KYDKZTLAKLBPLKRLRDLSLLTLLVLLYDMADMDLMGAMKDMMKMNTMOPMRUMURMVRMWKMXNMYRMZNNAD" +
  "NGNNIONOKNPRNZDOMRPABPENPGKPHPPKRPLNPYGQARRONRSDRUBRWFSARSBDSCRSDGSEKSGDSHP" +
  "SLESLLSOSSRDSSPSTDSTNSVCSYPSZLTHBTJSTMTTNDTOPTRYTTDTWDTZSUAHUGXUSDUYUUZSVED" +
  "VEFVESVNDVUVWSTXAFXCDXCGXOFXPFYERZARZMWZWG"
).match(/.../g) as readonly string[];

const ISO_4217_SET = new Set<string>(ISO_4217_CODES);
const REGION_KEY_PATTERN = /^[A-Z]{2}(?:-[A-Z0-9]{1,3})?$/;
const RESOURCE_KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const COOKIE_NAME_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;
const COOKIE_DOMAIN_PATTERN = /^\.?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const UNSAFE_CSS_PATTERN = /[;{}<>\\]|\/\*|\*\/|\burl\s*\(|\bexpression\s*\(|\b@import\b|\bjavascript:/i;

export type ConsentModel = "opt-in" | "opt-out";
export type CategoriesConfig = {
  analytics: boolean;
  marketing: boolean;
  preferences: boolean;
  saleOfData: boolean;
};

export type RegionOverrideValue =
  | ConsentModel
  | {
      id?: string;
      model?: ConsentModel;
      defaults?: Partial<CategoriesConfig>;
      locale?: string;
    };

export type CustomPixelPermissionsConfig = {
  analytics: boolean;
  marketing: boolean;
  preferences: boolean;
  saleOfData: "enabled" | "disabled" | "ldu";
};

export type CustomPixelPolicyConfig = {
  key: string;
  name: string;
  enabled: boolean;
  permissions: CustomPixelPermissionsConfig;
};

export type HydrogenShopConfig =
  | { channel: "hydrogen"; shopId: string; storefrontId: string }
  | { channel: "headless"; shopId: string };

export type BannerCategoryTextConfig = {
  label?: string;
  description?: string;
};

export type BannerTextConfig = {
  title?: string;
  description?: string;
  acceptAll?: string;
  rejectAll?: string;
  managePreferences?: string;
  preferencesTitle?: string;
  preferencesDescription?: string;
  save?: string;
  withdraw?: string;
  back?: string;
  reopenOptIn?: string;
  reopenOptOut?: string;
  gpcNotice?: string;
  saved?: string;
  withdrawn?: string;
  opened?: string;
  necessary?: BannerCategoryTextConfig;
  categories?: Partial<Record<"analytics" | "marketing" | "preferences" | "saleOfData", BannerCategoryTextConfig>>;
};

export type BannerThemeConfig = {
  surface: string;
  text: string;
  accent: string;
  onAccent: string;
  radius: string;
  font: string;
  shadow: string;
  zIndex: number;
};

export type PixelResourceConfig = {
  collector: string;
  token: SecretRef | null;
  tenantId: string;
  environment: "test" | "preview" | "production";
  debug: boolean;
  build: string;
  batchSize: number;
  flushMs: number;
  maxQueue: number;
  sessionMs: number;
  cookieDomain: string | null;
  shopify: {
    enabled: boolean;
    encode: "engine" | "archway";
    currency: string;
    publishStandard: boolean;
  };
  ga4: {
    outboundDataLayer: boolean;
    inboundDataLayerSource: boolean;
  };
  hydrogen: {
    installAnalyticsBus: boolean;
    bufferSize: number;
    shop: HydrogenShopConfig | null;
  };
  inApp: {
    enabled: boolean;
    endpoint: string | null;
    customerToken: SecretRef | null;
  };
  inbox: {
    enabled: boolean;
    baseUrl: string | null;
    feedId: string;
    customerToken: SecretRef | null;
  };
  customPixels: CustomPixelPolicyConfig[];
};

export type CmpResourceConfig = {
  enabled: boolean;
  policyRevision: string;
  shop: string | null;
  tenant: string | null;
  defaultRegion: string | null;
  regionOverrides: Record<string, RegionOverrideValue>;
  shopify: {
    install: boolean;
    mode: "wrap" | "replace";
    forward: boolean;
    headless: {
      headlessStorefront: boolean;
      checkoutRootDomain: string | null;
      storefrontRootDomain: string | null;
      storefrontAccessToken: SecretRef | null;
    } | null;
  };
  google: {
    enabled: boolean;
    waitForUpdate: number;
  };
  cookie: {
    name: string;
    domain: string | null;
    maxAgeDays: number;
  };
  publish: {
    tcf: boolean;
    gpp: boolean;
  };
  recordConsent: {
    enabled: boolean;
    endpoint: string | null;
    loads: boolean;
  };
  banner: {
    enabled: boolean;
    reopen: boolean;
    links: Array<{ label: string; href: string }>;
    text: BannerTextConfig;
    theme: BannerThemeConfig;
  };
};

export type PixelConfigResources = {
  pixel: PixelResourceConfig;
  cmp: CmpResourceConfig;
};

export type PixelConfigDocument = {
  schema: typeof PIXEL_CONFIG_SCHEMA_ID;
  schema_version: typeof PIXEL_CONFIG_SCHEMA_VERSION;
  content_sha256: string;
  resources: PixelConfigResources;
};

export type PixelConfigInput = {
  schema?: string;
  schema_version?: string;
  content_sha256?: string;
  resources?: {
    pixel?: Partial<Omit<PixelResourceConfig, "shopify" | "ga4" | "hydrogen" | "inApp" | "inbox">> & {
      shopify?: Partial<PixelResourceConfig["shopify"]>;
      ga4?: Partial<PixelResourceConfig["ga4"]>;
      hydrogen?: Partial<PixelResourceConfig["hydrogen"]>;
      inApp?: Partial<PixelResourceConfig["inApp"]>;
      inbox?: Partial<PixelResourceConfig["inbox"]>;
    };
    cmp?: Partial<Omit<CmpResourceConfig, "shopify" | "google" | "cookie" | "publish" | "recordConsent" | "banner">> & {
      shopify?: Partial<Omit<CmpResourceConfig["shopify"], "headless">> & {
        headless?: Partial<NonNullable<CmpResourceConfig["shopify"]["headless"]>> | null;
      };
      google?: Partial<CmpResourceConfig["google"]>;
      cookie?: Partial<CmpResourceConfig["cookie"]>;
      publish?: Partial<CmpResourceConfig["publish"]>;
      recordConsent?: Partial<CmpResourceConfig["recordConsent"]>;
      banner?: Partial<Omit<CmpResourceConfig["banner"], "theme">> & {
        theme?: Partial<BannerThemeConfig>;
      };
    };
  };
};

export type ConfigValidationIssue = {
  path: string;
  code: string;
  message: string;
};

export type ConfigValidationResult = {
  valid: boolean;
  issues: ConfigValidationIssue[];
  warnings: ConfigValidationIssue[];
  canonical: PixelConfigDocument | null;
};

export type DiffAction = "create" | "update" | "unchanged" | "delete";

export type ConfigDiffChange = {
  resource: string;
  action: DiffAction;
  before: unknown;
  after: unknown;
};

export type ConfigRiskSummary = {
  level: "low" | "medium" | "high";
  reasons: string[];
};

export type ConfigDiffPlan = {
  schema: typeof PIXEL_CONFIG_SCHEMA_ID;
  current_revision: string;
  desired_revision: string;
  plan_hash: string;
  prune: boolean;
  has_changes: boolean;
  summary: {
    create: number;
    update: number;
    delete: number;
    unchanged: number;
  };
  risk: ConfigRiskSummary;
  changes: ConfigDiffChange[];
};

export type ApplyOptions = {
  dryRun?: boolean;
  expectedRevision?: string;
  expectedPlanHash?: string;
  prune?: boolean;
};

export type ConfigApplyReceipt = {
  schema: typeof PIXEL_CONFIG_SCHEMA_ID;
  dry_run: boolean;
  applied: boolean;
  revision: string;
  previous_revision: string;
  plan: ConfigDiffPlan;
  config: PixelConfigDocument;
  rollback_snapshot: PixelConfigDocument;
};

export type CompiledRuntimeConfigs = {
  shopifyEnabled: boolean;
  cmpEnabled: boolean;
  pixelConfig: {
    collector: string;
    token?: string;
    tenantId: string;
    environment: "test" | "preview" | "production";
    debug: boolean;
    build: string;
    batchSize: number;
    flushMs: number;
    maxQueue: number;
    sessionMs: number;
    cookieDomain?: string;
  };
  shopifyConfig: {
    collector: string;
    token?: string;
    tenantId: string;
    environment: "test" | "preview" | "production";
    debug: boolean;
    build: string;
    batchSize: number;
    flushMs: number;
    maxQueue: number;
    sessionMs: number;
    cookieDomain?: string;
    encode: "engine" | "archway";
    currency: string;
    publishStandard: boolean;
  };
  cmpConfig: {
    policyRevision: string;
    shop?: string;
    tenant?: string;
    region?: string;
    regionOverrides: Record<string, RegionOverrideValue>;
    shopify: {
      install: boolean;
      mode: "wrap" | "replace";
      forward: boolean;
      headless?: {
        headlessStorefront?: true;
        checkoutRootDomain?: string;
        storefrontRootDomain?: string;
        storefrontAccessToken?: string;
      };
    };
    google: false | { waitForUpdate: number };
    cookie: {
      name: string;
      domain?: string;
      maxAgeDays: number;
    };
    publish: {
      tcf: boolean;
      gpp: boolean;
    };
    recordConsent?: {
      endpoint: string;
      loads: boolean;
    };
    banner:
      | false
      | {
          reopen: boolean;
          links: Array<{ label: string; href: string }>;
          text: BannerTextConfig;
        };
  };
  hydrogenBusConfig: {
    enabled: boolean;
    bufferSize: number;
    shop: HydrogenShopConfig | null;
  };
  ga4Config: {
    outboundDataLayer: boolean;
    inboundDataLayerSource: boolean;
  };
  inAppConfig: {
    enabled: boolean;
    endpoint?: string;
    customerToken?: string;
  };
  inboxConfig: {
    enabled: boolean;
    baseUrl?: string;
    feedId: string;
    customerToken?: string;
  };
  customPixels: CustomPixelPolicyConfig[];
  bannerCss: string;
  unresolvedSecretRefs: string[];
};

export function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonValue);
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      const next = value[key];
      if (next !== undefined) out[key] = sortJsonValue(next);
    }
    return out;
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortJsonValue(value));
}

export function revisionForDocument(doc: Pick<PixelConfigDocument, "content_sha256">): string {
  return `sha256:${doc.content_sha256}`;
}

const DEFAULT_THEME: BannerThemeConfig = {
  surface: "#ffffff",
  text: "#18181b",
  accent: "#114d48",
  onAccent: "#ffffff",
  radius: "8px",
  font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  shadow: "0 8px 32px rgb(0 0 0 / 0.18)",
  zIndex: 2147483000,
};

function defaultResources(): PixelConfigResources {
  return {
    pixel: {
      collector: "/api/collect",
      token: null,
      tenantId: "default",
      environment: "production",
      debug: false,
      build: "0",
      batchSize: 20,
      flushMs: 2000,
      maxQueue: 200,
      sessionMs: 1_800_000,
      cookieDomain: null,
      shopify: {
        enabled: true,
        encode: "engine",
        currency: "USD",
        publishStandard: true,
      },
      ga4: {
        outboundDataLayer: false,
        inboundDataLayerSource: false,
      },
      hydrogen: {
        installAnalyticsBus: false,
        bufferSize: 500,
        shop: null,
      },
      inApp: {
        enabled: false,
        endpoint: null,
        customerToken: null,
      },
      inbox: {
        enabled: false,
        baseUrl: null,
        feedId: "default",
        customerToken: null,
      },
      customPixels: [],
    },
    cmp: {
      enabled: true,
      policyRevision: "1",
      shop: null,
      tenant: null,
      defaultRegion: null,
      regionOverrides: {},
      shopify: {
        install: true,
        mode: "wrap",
        forward: false,
        headless: null,
      },
      google: {
        enabled: true,
        waitForUpdate: 500,
      },
      cookie: {
        name: "_archway_consent",
        domain: null,
        maxAgeDays: 180,
      },
      publish: {
        tcf: false,
        gpp: false,
      },
      recordConsent: {
        enabled: false,
        endpoint: null,
        loads: false,
      },
      banner: {
        enabled: true,
        reopen: true,
        links: [],
        text: {},
        theme: { ...DEFAULT_THEME },
      },
    },
  };
}

function normalizeCustomPixels(list: CustomPixelPolicyConfig[] | undefined): CustomPixelPolicyConfig[] {
  if (!Array.isArray(list)) return [];
  return [...list]
    .map((item) => ({
      key: item.key,
      name: item.name,
      enabled: item.enabled,
      permissions: {
        analytics: item.permissions.analytics,
        marketing: item.permissions.marketing,
        preferences: item.permissions.preferences,
        saleOfData: item.permissions.saleOfData,
      },
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

function normalizeRegionOverrides(
  overrides: Record<string, RegionOverrideValue> | undefined,
): Record<string, RegionOverrideValue> {
  if (!isPlainObject(overrides)) return {};
  const out: Record<string, RegionOverrideValue> = {};
  for (const key of Object.keys(overrides).sort()) {
    const val = overrides[key]!;
    out[key] = isPlainObject(val) ? (sortJsonValue(val) as RegionOverrideValue) : val;
  }
  return out;
}

export function createDefaultPixelConfig(): PixelConfigDocument {
  return canonicalizePixelConfig({
    schema: PIXEL_CONFIG_SCHEMA_ID,
    schema_version: PIXEL_CONFIG_SCHEMA_VERSION,
    resources: defaultResources(),
  });
}

export function canonicalizePixelConfig(input: PixelConfigInput): PixelConfigDocument {
  const base = defaultResources();
  const inPixel = input.resources?.pixel;
  const inCmp = input.resources?.cmp;

  const resources: PixelConfigResources = {
    pixel: {
      collector: inPixel?.collector ?? base.pixel.collector,
      token: inPixel?.token !== undefined ? inPixel.token : base.pixel.token,
      tenantId: inPixel?.tenantId ?? base.pixel.tenantId,
      environment: inPixel?.environment ?? base.pixel.environment,
      debug: inPixel?.debug ?? (inPixel?.environment ? inPixel.environment !== "production" : base.pixel.debug),
      build: inPixel?.build ?? base.pixel.build,
      batchSize: inPixel?.batchSize ?? base.pixel.batchSize,
      flushMs: inPixel?.flushMs ?? base.pixel.flushMs,
      maxQueue: inPixel?.maxQueue ?? base.pixel.maxQueue,
      sessionMs: inPixel?.sessionMs ?? base.pixel.sessionMs,
      cookieDomain: inPixel?.cookieDomain !== undefined ? inPixel.cookieDomain : base.pixel.cookieDomain,
      shopify: {
        enabled: inPixel?.shopify?.enabled ?? base.pixel.shopify.enabled,
        encode: inPixel?.shopify?.encode ?? base.pixel.shopify.encode,
        currency: inPixel?.shopify?.currency ?? base.pixel.shopify.currency,
        publishStandard: inPixel?.shopify?.publishStandard ?? base.pixel.shopify.publishStandard,
      },
      ga4: {
        outboundDataLayer: inPixel?.ga4?.outboundDataLayer ?? base.pixel.ga4.outboundDataLayer,
        inboundDataLayerSource: inPixel?.ga4?.inboundDataLayerSource ?? base.pixel.ga4.inboundDataLayerSource,
      },
      hydrogen: {
        installAnalyticsBus: inPixel?.hydrogen?.installAnalyticsBus ?? base.pixel.hydrogen.installAnalyticsBus,
        bufferSize: inPixel?.hydrogen?.bufferSize ?? base.pixel.hydrogen.bufferSize,
        shop: inPixel?.hydrogen?.shop !== undefined ? inPixel.hydrogen.shop : base.pixel.hydrogen.shop,
      },
      inApp: {
        enabled: inPixel?.inApp?.enabled ?? base.pixel.inApp.enabled,
        endpoint: inPixel?.inApp?.endpoint !== undefined ? inPixel.inApp.endpoint : base.pixel.inApp.endpoint,
        customerToken:
          inPixel?.inApp?.customerToken !== undefined ? inPixel.inApp.customerToken : base.pixel.inApp.customerToken,
      },
      inbox: {
        enabled: inPixel?.inbox?.enabled ?? base.pixel.inbox.enabled,
        baseUrl: inPixel?.inbox?.baseUrl !== undefined ? inPixel.inbox.baseUrl : base.pixel.inbox.baseUrl,
        feedId: inPixel?.inbox?.feedId ?? base.pixel.inbox.feedId,
        customerToken:
          inPixel?.inbox?.customerToken !== undefined ? inPixel.inbox.customerToken : base.pixel.inbox.customerToken,
      },
      customPixels: normalizeCustomPixels(inPixel?.customPixels),
    },
    cmp: {
      enabled: inCmp?.enabled ?? base.cmp.enabled,
      policyRevision: inCmp?.policyRevision ?? base.cmp.policyRevision,
      shop: inCmp?.shop !== undefined ? inCmp.shop : base.cmp.shop,
      tenant: inCmp?.tenant !== undefined ? inCmp.tenant : base.cmp.tenant,
      defaultRegion: inCmp?.defaultRegion !== undefined ? inCmp.defaultRegion : base.cmp.defaultRegion,
      regionOverrides: normalizeRegionOverrides(inCmp?.regionOverrides),
      shopify: {
        install: inCmp?.shopify?.install ?? base.cmp.shopify.install,
        mode: inCmp?.shopify?.mode ?? base.cmp.shopify.mode,
        forward: inCmp?.shopify?.forward ?? base.cmp.shopify.forward,
        headless:
          inCmp?.shopify?.headless === null || inCmp?.shopify?.headless === undefined
            ? null
            : {
                headlessStorefront: inCmp.shopify.headless.headlessStorefront ?? true,
                checkoutRootDomain: inCmp.shopify.headless.checkoutRootDomain ?? null,
                storefrontRootDomain: inCmp.shopify.headless.storefrontRootDomain ?? null,
                storefrontAccessToken: inCmp.shopify.headless.storefrontAccessToken ?? null,
              },
      },
      google: {
        enabled: inCmp?.google?.enabled ?? base.cmp.google.enabled,
        waitForUpdate: inCmp?.google?.waitForUpdate ?? base.cmp.google.waitForUpdate,
      },
      cookie: {
        name: inCmp?.cookie?.name ?? base.cmp.cookie.name,
        domain: inCmp?.cookie?.domain !== undefined ? inCmp.cookie.domain : base.cmp.cookie.domain,
        maxAgeDays: inCmp?.cookie?.maxAgeDays ?? base.cmp.cookie.maxAgeDays,
      },
      publish: {
        tcf: inCmp?.publish?.tcf ?? base.cmp.publish.tcf,
        gpp: inCmp?.publish?.gpp ?? base.cmp.publish.gpp,
      },
      recordConsent: {
        enabled: inCmp?.recordConsent?.enabled ?? base.cmp.recordConsent.enabled,
        endpoint: inCmp?.recordConsent?.endpoint !== undefined ? inCmp.recordConsent.endpoint : base.cmp.recordConsent.endpoint,
        loads: inCmp?.recordConsent?.loads ?? base.cmp.recordConsent.loads,
      },
      banner: {
        enabled: inCmp?.banner?.enabled ?? base.cmp.banner.enabled,
        reopen: inCmp?.banner?.reopen ?? base.cmp.banner.reopen,
        links: Array.isArray(inCmp?.banner?.links)
          ? inCmp.banner.links.map((link) => ({ label: link.label, href: link.href }))
          : [],
        text: isPlainObject(inCmp?.banner?.text)
          ? (sortJsonValue(inCmp.banner.text) as BannerTextConfig)
          : {},
        theme: {
          surface: inCmp?.banner?.theme?.surface ?? DEFAULT_THEME.surface,
          text: inCmp?.banner?.theme?.text ?? DEFAULT_THEME.text,
          accent: inCmp?.banner?.theme?.accent ?? DEFAULT_THEME.accent,
          onAccent: inCmp?.banner?.theme?.onAccent ?? DEFAULT_THEME.onAccent,
          radius: inCmp?.banner?.theme?.radius ?? DEFAULT_THEME.radius,
          font: inCmp?.banner?.theme?.font ?? DEFAULT_THEME.font,
          shadow: inCmp?.banner?.theme?.shadow ?? DEFAULT_THEME.shadow,
          zIndex: inCmp?.banner?.theme?.zIndex ?? DEFAULT_THEME.zIndex,
        },
      },
    },
  };

  const sortedResources = sortJsonValue(resources) as PixelConfigResources;
  const bodyForHash = {
    schema: PIXEL_CONFIG_SCHEMA_ID,
    schema_version: PIXEL_CONFIG_SCHEMA_VERSION,
    resources: sortedResources,
  };
  const content_sha256 = sha256Hex(canonicalJson(bodyForHash));
  return sortJsonValue({
    schema: PIXEL_CONFIG_SCHEMA_ID,
    schema_version: PIXEL_CONFIG_SCHEMA_VERSION,
    content_sha256,
    resources: sortedResources,
  }) as PixelConfigDocument;
}

function deepMergeOverlay(base: unknown, overlay: unknown): unknown {
  if (overlay === undefined) return base;
  if (overlay === null || typeof overlay !== "object" || Array.isArray(overlay)) return structuredClone(overlay);
  if (isSecretRefObject(overlay)) return { $secretRef: overlay.$secretRef };
  if (!isPlainObject(base)) return structuredClone(overlay);
  const result: Record<string, unknown> = { ...base };
  for (const key of Object.keys(overlay)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const val = (overlay as Record<string, unknown>)[key];
    if (val === undefined) continue;
    result[key] = deepMergeOverlay(result[key], val);
  }
  return result;
}

export function mergeRawConfigOverlay(
  base: PixelConfigInput,
  overlay: Record<string, unknown>,
): unknown {
  const canonicalBase = canonicalizePixelConfig(base);
  const merged = deepMergeOverlay(canonicalBase, overlay);
  if (isPlainObject(merged)) {
    delete merged.content_sha256;
  }
  return merged;
}

export function mergeConfigOverlay(base: PixelConfigInput, overlay: Record<string, unknown>): PixelConfigDocument {
  const merged = mergeRawConfigOverlay(base, overlay);
  const checked = validatePixelConfig(merged);
  if (!checked.valid || !checked.canonical) {
    throw new ConfigApplyError(
      "CONFIG_INVALID",
      checked.issues.map((i) => `${i.path}: ${i.message}`).join("; "),
      400,
    );
  }
  return checked.canonical;
}

function isSafeEndpointOrPath(value: string, allowLocalHttp: boolean): boolean {
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return true;
    if (allowLocalHttp && url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isSafeLinkHref(value: string): boolean {
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

function validateSecretRefField(
  value: unknown,
  path: string,
  issues: ConfigValidationIssue[],
): void {
  if (value === null || value === undefined) return;
  if (typeof value === "string") {
    issues.push({
      path,
      code: "RAW_SECRET_FORBIDDEN",
      message: `${path} must use a structured { "$secretRef": "..." } reference instead of a raw string`,
    });
    return;
  }
  if (!isValidSecretRef(value)) {
    issues.push({
      path,
      code: "INVALID_SECRET_REF",
      message: `${path} must match { "$secretRef": "${SECRET_REF_PATTERN.source}" }`,
    });
  }
}

function isSafeCssValue(value: unknown): boolean {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 200) return false;
  return !UNSAFE_CSS_PATTERN.test(value);
}

const US_SUBDIVISIONS = new Set(
  (
    "AK AL AR AZ CA CO CT DC DE FL GA HI IA ID IL IN KS KY LA MA MD ME MI MN MO MS " +
    "MT NC ND NE NH NJ NM NV NY OH OK OR PA RI SC SD TN TX UT VA VT WA WI WV WY AS GU MP PR UM VI"
  ).split(" "),
);

function builtInConsentModelForKey(key: string): ConsentModel {
  const parts = key.split("-");
  const country = parts[0] ?? "";
  const sub = parts[1];
  if (country === "US") {
    if (!sub) return "opt-out";
    return US_SUBDIVISIONS.has(sub) ? "opt-out" : "opt-in";
  }
  return "opt-in";
}

function effectiveModelForRegionKey(
  key: string,
  overrides: Readonly<Record<string, RegionOverrideValue>>,
): ConsentModel {
  const country = key.split("-")[0] ?? key;
  const base = builtInConsentModelForKey(key);
  const candidates = key === country ? [key] : [key, country];
  for (const candidate of candidates) {
    if (!Object.hasOwn(overrides, candidate)) continue;
    const o = overrides[candidate]!;
    if (o === "opt-in" || o === "opt-out") return o;
    if (o.model === "opt-in" || o.model === "opt-out") return o.model;
    return base;
  }
  return base;
}

function checkAllowedKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  basePath: string,
  issues: ConfigValidationIssue[],
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      issues.push({
        path: basePath ? `${basePath}.${key}` : key,
        code: "UNKNOWN_PROPERTY",
        message: `Unknown property "${key}" is not allowed at ${basePath || "$"}`,
      });
    }
  }
}

function checkOptionalBoolean(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  issues: ConfigValidationIssue[],
): void {
  if (obj[key] !== undefined && typeof obj[key] !== "boolean") {
    issues.push({ path, code: "INVALID_TYPE", message: `${path} must be a boolean` });
  }
}

function checkOptionalNonEmptyString(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  maxLen: number,
  issues: ConfigValidationIssue[],
): void {
  const val = obj[key];
  if (val !== undefined && (typeof val !== "string" || val.trim().length === 0 || val.length > maxLen)) {
    issues.push({ path, code: "INVALID_TYPE", message: `${path} must be a non-empty string up to ${maxLen} characters` });
  }
}

function checkOptionalNullableString(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  issues: ConfigValidationIssue[],
): void {
  const val = obj[key];
  if (val !== undefined && val !== null && typeof val !== "string") {
    issues.push({ path, code: "INVALID_TYPE", message: `${path} must be a string or null` });
  }
}

function validateBannerTextObject(
  text: unknown,
  basePath: string,
  issues: ConfigValidationIssue[],
): void {
  if (!isPlainObject(text)) {
    issues.push({ path: basePath, code: "INVALID_BANNER_TEXT", message: `${basePath} must be an object` });
    return;
  }
  const stringFields = new Set([
    "title",
    "description",
    "acceptAll",
    "rejectAll",
    "managePreferences",
    "preferencesTitle",
    "preferencesDescription",
    "save",
    "withdraw",
    "back",
    "reopenOptIn",
    "reopenOptOut",
    "gpcNotice",
    "saved",
    "withdrawn",
    "opened",
  ]);
  for (const [k, v] of Object.entries(text)) {
    const p = `${basePath}.${k}`;
    if (stringFields.has(k)) {
      if (v !== undefined && typeof v !== "string") {
        issues.push({ path: p, code: "INVALID_TYPE", message: `${p} must be a string` });
      }
    } else if (k === "necessary") {
      if (!isPlainObject(v)) {
        issues.push({ path: p, code: "INVALID_TYPE", message: `${p} must be an object` });
      } else {
        checkAllowedKeys(v, new Set(["label", "description"]), p, issues);
        if (v.label !== undefined && typeof v.label !== "string") {
          issues.push({ path: `${p}.label`, code: "INVALID_TYPE", message: `${p}.label must be a string` });
        }
        if (v.description !== undefined && typeof v.description !== "string") {
          issues.push({ path: `${p}.description`, code: "INVALID_TYPE", message: `${p}.description must be a string` });
        }
      }
    } else if (k === "categories") {
      if (!isPlainObject(v)) {
        issues.push({ path: p, code: "INVALID_TYPE", message: `${p} must be an object` });
      } else {
        checkAllowedKeys(v, new Set(["analytics", "marketing", "preferences", "saleOfData"]), p, issues);
        for (const [cat, catVal] of Object.entries(v)) {
          const cp = `${p}.${cat}`;
          if (!isPlainObject(catVal)) {
            issues.push({ path: cp, code: "INVALID_TYPE", message: `${cp} must be an object` });
          } else {
            checkAllowedKeys(catVal, new Set(["label", "description"]), cp, issues);
            if (catVal.label !== undefined && typeof catVal.label !== "string") {
              issues.push({ path: `${cp}.label`, code: "INVALID_TYPE", message: `${cp}.label must be a string` });
            }
            if (catVal.description !== undefined && typeof catVal.description !== "string") {
              issues.push({ path: `${cp}.description`, code: "INVALID_TYPE", message: `${cp}.description must be a string` });
            }
          }
        }
      }
    } else {
      issues.push({ path: p, code: "UNKNOWN_PROPERTY", message: `Unknown property "${k}" in ${basePath}` });
    }
  }
}

export function validatePixelConfig(input: unknown): ConfigValidationResult {
  const issues: ConfigValidationIssue[] = [];
  const warnings: ConfigValidationIssue[] = [];

  if (!isPlainObject(input)) {
    return {
      valid: false,
      issues: [{ path: "$", code: "INVALID_DOCUMENT", message: "Config document must be a JSON object" }],
      warnings,
      canonical: null,
    };
  }

  for (const finding of scanValueForRawSecrets(input)) {
    issues.push({
      path: finding.path,
      code: "RAW_SECRET_FORBIDDEN",
      message: `Raw secret material (${finding.rule}) is forbidden in config JSON; use { "$secretRef": "..." }`,
    });
  }

  checkAllowedKeys(input, new Set(["schema", "schema_version", "content_sha256", "resources"]), "", issues);

  if (input.content_sha256 !== undefined && (typeof input.content_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(input.content_sha256))) {
    issues.push({
      path: "content_sha256",
      code: "INVALID_CONTENT_HASH",
      message: "content_sha256 must be a 64-character lowercase hex SHA-256 string",
    });
  }

  if (input.schema !== PIXEL_CONFIG_SCHEMA_ID) {
    issues.push({
      path: "schema",
      code: "INVALID_SCHEMA",
      message: `schema must be "${PIXEL_CONFIG_SCHEMA_ID}"`,
    });
  }

  if (input.schema_version !== PIXEL_CONFIG_SCHEMA_VERSION) {
    issues.push({
      path: "schema_version",
      code: "INVALID_SCHEMA_VERSION",
      message: `schema_version must be "${PIXEL_CONFIG_SCHEMA_VERSION}"`,
    });
  }

  if (!isPlainObject(input.resources)) {
    issues.push({
      path: "resources",
      code: "MISSING_RESOURCES",
      message: "resources must be an object containing pixel and cmp settings",
    });
    return { valid: false, issues, warnings, canonical: null };
  }

  checkAllowedKeys(input.resources, new Set(["pixel", "cmp"]), "resources", issues);

  const rawPixel = input.resources.pixel;
  const rawCmp = input.resources.cmp;
  if (!isPlainObject(rawPixel)) {
    issues.push({ path: "resources.pixel", code: "MISSING_PIXEL", message: "resources.pixel must be an object" });
  }
  if (!isPlainObject(rawCmp)) {
    issues.push({ path: "resources.cmp", code: "MISSING_CMP", message: "resources.cmp must be an object" });
  }
  if (!isPlainObject(rawPixel) || !isPlainObject(rawCmp)) {
    return { valid: false, issues, warnings, canonical: null };
  }

  checkAllowedKeys(
    rawPixel,
    new Set([
      "collector",
      "token",
      "tenantId",
      "environment",
      "debug",
      "build",
      "batchSize",
      "flushMs",
      "maxQueue",
      "sessionMs",
      "cookieDomain",
      "shopify",
      "ga4",
      "hydrogen",
      "inApp",
      "inbox",
      "customPixels",
    ]),
    "resources.pixel",
    issues,
  );

  checkOptionalNonEmptyString(rawPixel, "tenantId", "resources.pixel.tenantId", 128, issues);
  checkOptionalNonEmptyString(rawPixel, "build", "resources.pixel.build", 128, issues);
  checkOptionalBoolean(rawPixel, "debug", "resources.pixel.debug", issues);

  validateSecretRefField(rawPixel.token, "resources.pixel.token", issues);

  const env = rawPixel.environment ?? "production";
  if (env !== "test" && env !== "preview" && env !== "production") {
    issues.push({
      path: "resources.pixel.environment",
      code: "INVALID_ENVIRONMENT",
      message: 'environment must be "test", "preview", or "production"',
    });
  }
  const allowLocalHttp = env === "test";

  if (typeof rawPixel.collector !== "string" || !isSafeEndpointOrPath(rawPixel.collector, allowLocalHttp)) {
    issues.push({
      path: "resources.pixel.collector",
      code: "INVALID_COLLECTOR_URL",
      message: "collector must be a same-origin path (/...) or an https:// URL (http://localhost allowed only in test)",
    });
  }

  if (rawPixel.cookieDomain !== undefined && rawPixel.cookieDomain !== null) {
    if (typeof rawPixel.cookieDomain !== "string" || !COOKIE_DOMAIN_PATTERN.test(rawPixel.cookieDomain)) {
      issues.push({
        path: "resources.pixel.cookieDomain",
        code: "INVALID_COOKIE_DOMAIN",
        message: "cookieDomain must be a valid domain such as .example.com",
      });
    }
  }

  if (rawPixel.shopify !== undefined && !isPlainObject(rawPixel.shopify)) {
    issues.push({ path: "resources.pixel.shopify", code: "INVALID_TYPE", message: "resources.pixel.shopify must be an object" });
  }
  const rawShopify = isPlainObject(rawPixel.shopify) ? rawPixel.shopify : {};
  if (isPlainObject(rawPixel.shopify)) {
    checkAllowedKeys(rawShopify, new Set(["enabled", "encode", "currency", "publishStandard"]), "resources.pixel.shopify", issues);
    checkOptionalBoolean(rawShopify, "enabled", "resources.pixel.shopify.enabled", issues);
    checkOptionalBoolean(rawShopify, "publishStandard", "resources.pixel.shopify.publishStandard", issues);
  }
  const shopifyEnabled = rawShopify.enabled !== false;
  const shopifyEncode = rawShopify.encode ?? "engine";
  if (shopifyEncode !== "engine" && shopifyEncode !== "archway") {
    issues.push({
      path: "resources.pixel.shopify.encode",
      code: "INVALID_SHOPIFY_ENCODE",
      message: 'shopify.encode must be "engine" or "archway"',
    });
  }
  const currency = rawShopify.currency ?? "USD";
  if (typeof currency !== "string" || !ISO_4217_SET.has(currency)) {
    issues.push({
      path: "resources.pixel.shopify.currency",
      code: "INVALID_CURRENCY",
      message: `shopify.currency "${String(currency)}" is not a supported ISO 4217 currency code`,
    });
  }

  const batchSize = rawPixel.batchSize ?? 20;
  const maxBatchSize = shopifyEnabled && shopifyEncode === "engine" ? 100 : 500;
  if (typeof batchSize !== "number" || !Number.isInteger(batchSize) || batchSize < 1 || batchSize > maxBatchSize) {
    issues.push({
      path: "resources.pixel.batchSize",
      code: "INVALID_BATCH_SIZE",
      message: `batchSize must be an integer between 1 and ${maxBatchSize}`,
    });
  }

  const flushMs = rawPixel.flushMs ?? 2000;
  if (typeof flushMs !== "number" || !Number.isInteger(flushMs) || flushMs < 100 || flushMs > 60_000) {
    issues.push({
      path: "resources.pixel.flushMs",
      code: "INVALID_FLUSH_MS",
      message: "flushMs must be an integer between 100 and 60000",
    });
  }

  const maxQueue = rawPixel.maxQueue ?? 200;
  if (typeof maxQueue !== "number" || !Number.isInteger(maxQueue) || maxQueue < 10 || maxQueue > 2000) {
    issues.push({
      path: "resources.pixel.maxQueue",
      code: "INVALID_MAX_QUEUE",
      message: "maxQueue must be an integer between 10 and 2000",
    });
  }

  const sessionMs = rawPixel.sessionMs ?? 1_800_000;
  if (typeof sessionMs !== "number" || !Number.isInteger(sessionMs) || sessionMs < 60_000 || sessionMs > 86_400_000) {
    issues.push({
      path: "resources.pixel.sessionMs",
      code: "INVALID_SESSION_MS",
      message: "sessionMs must be an integer between 60000 and 86400000",
    });
  }

  if (rawPixel.ga4 !== undefined) {
    if (!isPlainObject(rawPixel.ga4)) {
      issues.push({ path: "resources.pixel.ga4", code: "INVALID_TYPE", message: "resources.pixel.ga4 must be an object" });
    } else {
      checkAllowedKeys(rawPixel.ga4, new Set(["outboundDataLayer", "inboundDataLayerSource"]), "resources.pixel.ga4", issues);
      checkOptionalBoolean(rawPixel.ga4, "outboundDataLayer", "resources.pixel.ga4.outboundDataLayer", issues);
      checkOptionalBoolean(rawPixel.ga4, "inboundDataLayerSource", "resources.pixel.ga4.inboundDataLayerSource", issues);
    }
  }

  if (rawPixel.hydrogen !== undefined) {
    if (!isPlainObject(rawPixel.hydrogen)) {
      issues.push({ path: "resources.pixel.hydrogen", code: "INVALID_TYPE", message: "resources.pixel.hydrogen must be an object" });
    } else {
      checkAllowedKeys(rawPixel.hydrogen, new Set(["installAnalyticsBus", "bufferSize", "shop"]), "resources.pixel.hydrogen", issues);
      checkOptionalBoolean(rawPixel.hydrogen, "installAnalyticsBus", "resources.pixel.hydrogen.installAnalyticsBus", issues);
      const buf = rawPixel.hydrogen.bufferSize ?? 500;
      if (typeof buf !== "number" || !Number.isInteger(buf) || buf < 10 || buf > 5000) {
        issues.push({
          path: "resources.pixel.hydrogen.bufferSize",
          code: "INVALID_BUFFER_SIZE",
          message: "hydrogen.bufferSize must be an integer between 10 and 5000",
        });
      }
      if (rawPixel.hydrogen.shop !== undefined && rawPixel.hydrogen.shop !== null) {
        const s = rawPixel.hydrogen.shop;
        if (!isPlainObject(s) || (s.channel !== "hydrogen" && s.channel !== "headless") || typeof s.shopId !== "string" || !s.shopId.trim()) {
          issues.push({
            path: "resources.pixel.hydrogen.shop",
            code: "INVALID_HYDROGEN_SHOP",
            message: 'hydrogen.shop must have channel ("hydrogen" | "headless") and non-empty shopId',
          });
        } else if (s.channel === "hydrogen") {
          checkAllowedKeys(s, new Set(["channel", "shopId", "storefrontId"]), "resources.pixel.hydrogen.shop", issues);
          if (typeof s.storefrontId !== "string" || !s.storefrontId.trim()) {
            issues.push({
              path: "resources.pixel.hydrogen.shop.storefrontId",
              code: "INVALID_HYDROGEN_STOREFRONT_ID",
              message: 'hydrogen.shop.storefrontId is required when channel is "hydrogen"',
            });
          }
        } else {
          checkAllowedKeys(s, new Set(["channel", "shopId"]), "resources.pixel.hydrogen.shop", issues);
        }
      }
    }
  }

  if (rawPixel.inApp !== undefined) {
    if (!isPlainObject(rawPixel.inApp)) {
      issues.push({ path: "resources.pixel.inApp", code: "INVALID_TYPE", message: "resources.pixel.inApp must be an object" });
    } else {
      checkAllowedKeys(rawPixel.inApp, new Set(["enabled", "endpoint", "customerToken"]), "resources.pixel.inApp", issues);
      checkOptionalBoolean(rawPixel.inApp, "enabled", "resources.pixel.inApp.enabled", issues);
      checkOptionalNullableString(rawPixel.inApp, "endpoint", "resources.pixel.inApp.endpoint", issues);
      validateSecretRefField(rawPixel.inApp.customerToken, "resources.pixel.inApp.customerToken", issues);
      if (rawPixel.inApp.enabled === true) {
        if (typeof rawPixel.inApp.endpoint !== "string" || !isSafeEndpointOrPath(rawPixel.inApp.endpoint, allowLocalHttp)) {
          issues.push({
            path: "resources.pixel.inApp.endpoint",
            code: "INVALID_INAPP_ENDPOINT",
            message: "inApp.endpoint must be a safe path or https:// URL when inApp.enabled is true",
          });
        }
      }
    }
  }

  if (rawPixel.inbox !== undefined) {
    if (!isPlainObject(rawPixel.inbox)) {
      issues.push({ path: "resources.pixel.inbox", code: "INVALID_TYPE", message: "resources.pixel.inbox must be an object" });
    } else {
      checkAllowedKeys(rawPixel.inbox, new Set(["enabled", "baseUrl", "feedId", "customerToken"]), "resources.pixel.inbox", issues);
      checkOptionalBoolean(rawPixel.inbox, "enabled", "resources.pixel.inbox.enabled", issues);
      checkOptionalNullableString(rawPixel.inbox, "baseUrl", "resources.pixel.inbox.baseUrl", issues);
      checkOptionalNonEmptyString(rawPixel.inbox, "feedId", "resources.pixel.inbox.feedId", 64, issues);
      validateSecretRefField(rawPixel.inbox.customerToken, "resources.pixel.inbox.customerToken", issues);
      if (rawPixel.inbox.enabled === true) {
        if (typeof rawPixel.inbox.baseUrl !== "string" || !isSafeEndpointOrPath(rawPixel.inbox.baseUrl, allowLocalHttp)) {
          issues.push({
            path: "resources.pixel.inbox.baseUrl",
            code: "INVALID_INBOX_BASE_URL",
            message: "inbox.baseUrl must be a safe path or https:// URL when inbox.enabled is true",
          });
        }
      }
    }
  }

  if (rawPixel.customPixels !== undefined) {
    if (!Array.isArray(rawPixel.customPixels)) {
      issues.push({
        path: "resources.pixel.customPixels",
        code: "INVALID_CUSTOM_PIXELS",
        message: "customPixels must be an array",
      });
    } else {
      const seenKeys = new Set<string>();
      for (let i = 0; i < rawPixel.customPixels.length; i++) {
        const entry = rawPixel.customPixels[i];
        const p = `resources.pixel.customPixels[${i}]`;
        if (!isPlainObject(entry)) {
          issues.push({ path: p, code: "INVALID_CUSTOM_PIXEL", message: "custom pixel entry must be an object" });
          continue;
        }
        checkAllowedKeys(entry, new Set(["key", "name", "enabled", "permissions"]), p, issues);
        if (typeof entry.key !== "string" || !RESOURCE_KEY_PATTERN.test(entry.key)) {
          issues.push({ path: `${p}.key`, code: "INVALID_RESOURCE_KEY", message: "custom pixel key must match ^[a-z0-9][a-z0-9_-]{0,63}$" });
        } else if (seenKeys.has(entry.key)) {
          issues.push({ path: `${p}.key`, code: "DUPLICATE_RESOURCE_KEY", message: `duplicate custom pixel key "${entry.key}"` });
        } else {
          seenKeys.add(entry.key);
        }
        if (typeof entry.name !== "string" || entry.name.trim().length === 0 || entry.name.length > 128) {
          issues.push({ path: `${p}.name`, code: "INVALID_CUSTOM_PIXEL_NAME", message: "custom pixel name is required (1..128 chars)" });
        }
        if (typeof entry.enabled !== "boolean") {
          issues.push({ path: `${p}.enabled`, code: "INVALID_CUSTOM_PIXEL_ENABLED", message: "custom pixel enabled must be boolean" });
        }
        if (!isPlainObject(entry.permissions)) {
          issues.push({ path: `${p}.permissions`, code: "INVALID_CUSTOM_PIXEL_PERMISSIONS", message: "permissions must be an object" });
        } else {
          checkAllowedKeys(entry.permissions, new Set(["analytics", "marketing", "preferences", "saleOfData"]), `${p}.permissions`, issues);
          for (const boolKey of ["analytics", "marketing", "preferences"] as const) {
            if (typeof entry.permissions[boolKey] !== "boolean") {
              issues.push({
                path: `${p}.permissions.${boolKey}`,
                code: "INVALID_TYPE",
                message: `${p}.permissions.${boolKey} must be a boolean`,
              });
            }
          }
          const sale = entry.permissions.saleOfData;
          if (sale !== "enabled" && sale !== "disabled" && sale !== "ldu") {
            issues.push({
              path: `${p}.permissions.saleOfData`,
              code: "INVALID_SALE_OF_DATA_MODE",
              message: 'saleOfData must be "enabled", "disabled", or "ldu"',
            });
          }
        }
      }
    }
  }

  checkAllowedKeys(
    rawCmp,
    new Set([
      "enabled",
      "policyRevision",
      "shop",
      "tenant",
      "defaultRegion",
      "regionOverrides",
      "shopify",
      "google",
      "cookie",
      "publish",
      "recordConsent",
      "banner",
    ]),
    "resources.cmp",
    issues,
  );
  checkOptionalBoolean(rawCmp, "enabled", "resources.cmp.enabled", issues);
  checkOptionalNullableString(rawCmp, "shop", "resources.cmp.shop", issues);
  checkOptionalNullableString(rawCmp, "tenant", "resources.cmp.tenant", issues);

  if (typeof rawCmp.policyRevision !== "string" || rawCmp.policyRevision.trim().length === 0 || rawCmp.policyRevision.length > 64) {
    issues.push({
      path: "resources.cmp.policyRevision",
      code: "INVALID_POLICY_REVISION",
      message: "policyRevision must be a non-empty string up to 64 characters",
    });
  }

  if (rawCmp.defaultRegion !== undefined && rawCmp.defaultRegion !== null) {
    if (typeof rawCmp.defaultRegion !== "string" || !REGION_KEY_PATTERN.test(rawCmp.defaultRegion)) {
      issues.push({
        path: "resources.cmp.defaultRegion",
        code: "INVALID_REGION_CODE",
        message: "defaultRegion must match ISO CC or CC-SUB format (for example US-CA or DE)",
      });
    }
  }

  if (rawCmp.regionOverrides !== undefined) {
    if (!isPlainObject(rawCmp.regionOverrides)) {
      issues.push({
        path: "resources.cmp.regionOverrides",
        code: "INVALID_REGION_OVERRIDES",
        message: "regionOverrides must be an object keyed by CC or CC-SUB",
      });
    } else {
      for (const [key, val] of Object.entries(rawCmp.regionOverrides)) {
        const p = `resources.cmp.regionOverrides.${key}`;
        if (!REGION_KEY_PATTERN.test(key)) {
          issues.push({
            path: p,
            code: "INVALID_REGION_KEY",
            message: `regionOverrides key "${key}" must match CC or CC-SUB (for example US-NY or AU)`,
          });
        }
        if (val !== "opt-in" && val !== "opt-out") {
          if (!isPlainObject(val)) {
            issues.push({
              path: p,
              code: "INVALID_REGION_OVERRIDE",
              message: 'region override must be "opt-in", "opt-out", or an override object',
            });
          } else {
            checkAllowedKeys(val, new Set(["id", "model", "locale", "defaults"]), p, issues);
            checkOptionalNonEmptyString(val, "id", `${p}.id`, 64, issues);
            if (val.locale !== undefined && (typeof val.locale !== "string" || val.locale.length < 2 || val.locale.length > 16)) {
              issues.push({ path: `${p}.locale`, code: "INVALID_TYPE", message: `${p}.locale must be a string (2..16 chars)` });
            }
            if (val.model !== undefined && val.model !== "opt-in" && val.model !== "opt-out") {
              issues.push({
                path: `${p}.model`,
                code: "INVALID_CONSENT_MODEL",
                message: 'region override model must be "opt-in" or "opt-out"',
              });
            }
            if (val.defaults !== undefined) {
              if (!isPlainObject(val.defaults)) {
                issues.push({ path: `${p}.defaults`, code: "INVALID_TYPE", message: `${p}.defaults must be an object` });
              } else {
                checkAllowedKeys(
                  val.defaults,
                  new Set(["analytics", "marketing", "preferences", "saleOfData"]),
                  `${p}.defaults`,
                  issues,
                );
                for (const catKey of ["analytics", "marketing", "preferences", "saleOfData"] as const) {
                  checkOptionalBoolean(val.defaults, catKey, `${p}.defaults.${catKey}`, issues);
                }
              }
            }
          }
        }
      }
    }
  }

  if (rawCmp.shopify !== undefined) {
    if (!isPlainObject(rawCmp.shopify)) {
      issues.push({ path: "resources.cmp.shopify", code: "INVALID_TYPE", message: "resources.cmp.shopify must be an object" });
    } else {
      checkAllowedKeys(rawCmp.shopify, new Set(["install", "mode", "forward", "headless"]), "resources.cmp.shopify", issues);
      checkOptionalBoolean(rawCmp.shopify, "install", "resources.cmp.shopify.install", issues);
      checkOptionalBoolean(rawCmp.shopify, "forward", "resources.cmp.shopify.forward", issues);
      const mode = rawCmp.shopify.mode ?? "wrap";
      if (mode !== "wrap" && mode !== "replace") {
        issues.push({
          path: "resources.cmp.shopify.mode",
          code: "INVALID_SHOPIFY_MODE",
          message: 'cmp.shopify.mode must be "wrap" or "replace"',
        });
      }
      if (rawCmp.shopify.headless !== undefined && rawCmp.shopify.headless !== null) {
        if (!isPlainObject(rawCmp.shopify.headless)) {
          issues.push({
            path: "resources.cmp.shopify.headless",
            code: "INVALID_TYPE",
            message: "resources.cmp.shopify.headless must be an object or null",
          });
        } else {
          checkAllowedKeys(
            rawCmp.shopify.headless,
            new Set(["headlessStorefront", "checkoutRootDomain", "storefrontRootDomain", "storefrontAccessToken"]),
            "resources.cmp.shopify.headless",
            issues,
          );
          checkOptionalBoolean(
            rawCmp.shopify.headless,
            "headlessStorefront",
            "resources.cmp.shopify.headless.headlessStorefront",
            issues,
          );
          checkOptionalNullableString(
            rawCmp.shopify.headless,
            "checkoutRootDomain",
            "resources.cmp.shopify.headless.checkoutRootDomain",
            issues,
          );
          checkOptionalNullableString(
            rawCmp.shopify.headless,
            "storefrontRootDomain",
            "resources.cmp.shopify.headless.storefrontRootDomain",
            issues,
          );
          validateSecretRefField(
            rawCmp.shopify.headless.storefrontAccessToken,
            "resources.cmp.shopify.headless.storefrontAccessToken",
            issues,
          );
        }
      }
    }
  }

  if (rawCmp.google !== undefined) {
    if (!isPlainObject(rawCmp.google)) {
      issues.push({ path: "resources.cmp.google", code: "INVALID_TYPE", message: "resources.cmp.google must be an object" });
    } else {
      checkAllowedKeys(rawCmp.google, new Set(["enabled", "waitForUpdate"]), "resources.cmp.google", issues);
      checkOptionalBoolean(rawCmp.google, "enabled", "resources.cmp.google.enabled", issues);
      const wait = rawCmp.google.waitForUpdate ?? 500;
      if (typeof wait !== "number" || !Number.isInteger(wait) || wait < 50 || wait > 10_000) {
        issues.push({
          path: "resources.cmp.google.waitForUpdate",
          code: "INVALID_WAIT_FOR_UPDATE",
          message: "cmp.google.waitForUpdate must be an integer between 50 and 10000",
        });
      }
    }
  }

  if (rawCmp.cookie !== undefined) {
    if (!isPlainObject(rawCmp.cookie)) {
      issues.push({ path: "resources.cmp.cookie", code: "INVALID_TYPE", message: "resources.cmp.cookie must be an object" });
    } else {
      checkAllowedKeys(rawCmp.cookie, new Set(["name", "domain", "maxAgeDays"]), "resources.cmp.cookie", issues);
      const name = rawCmp.cookie.name ?? "_archway_consent";
      if (typeof name !== "string" || !COOKIE_NAME_PATTERN.test(name)) {
        issues.push({
          path: "resources.cmp.cookie.name",
          code: "INVALID_COOKIE_NAME",
          message: "cmp.cookie.name must contain only letters, digits, _, ., or -",
        });
      }
      if (rawCmp.cookie.domain !== undefined && rawCmp.cookie.domain !== null) {
        if (typeof rawCmp.cookie.domain !== "string" || !COOKIE_DOMAIN_PATTERN.test(rawCmp.cookie.domain)) {
          issues.push({
            path: "resources.cmp.cookie.domain",
            code: "INVALID_COOKIE_DOMAIN",
            message: "cmp.cookie.domain must be a valid domain such as .example.com",
          });
        }
      }
      const days = rawCmp.cookie.maxAgeDays ?? 180;
      if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > 395) {
        issues.push({
          path: "resources.cmp.cookie.maxAgeDays",
          code: "INVALID_COOKIE_MAX_AGE",
          message: "cmp.cookie.maxAgeDays must be an integer between 1 and 395",
        });
      }
    }
  }

  if (rawCmp.publish !== undefined) {
    if (!isPlainObject(rawCmp.publish)) {
      issues.push({ path: "resources.cmp.publish", code: "INVALID_TYPE", message: "resources.cmp.publish must be an object" });
    } else {
      checkAllowedKeys(rawCmp.publish, new Set(["tcf", "gpp"]), "resources.cmp.publish", issues);
      checkOptionalBoolean(rawCmp.publish, "tcf", "resources.cmp.publish.tcf", issues);
      checkOptionalBoolean(rawCmp.publish, "gpp", "resources.cmp.publish.gpp", issues);
      if (rawCmp.publish.tcf === true) {
        warnings.push({
          path: "resources.cmp.publish.tcf",
          code: "HOST_INSTALLER_REQUIRED",
          message: "publish.tcf is enabled; host must supply an IAB-enrolled tcfInstaller at runtime",
        });
      }
      if (rawCmp.publish.gpp === true) {
        warnings.push({
          path: "resources.cmp.publish.gpp",
          code: "HOST_INSTALLER_REQUIRED",
          message: "publish.gpp is enabled; host must supply a gpp installer at runtime",
        });
      }
    }
  }

  if (rawCmp.recordConsent !== undefined) {
    if (!isPlainObject(rawCmp.recordConsent)) {
      issues.push({ path: "resources.cmp.recordConsent", code: "INVALID_TYPE", message: "resources.cmp.recordConsent must be an object" });
    } else {
      checkAllowedKeys(rawCmp.recordConsent, new Set(["enabled", "endpoint", "loads"]), "resources.cmp.recordConsent", issues);
      checkOptionalBoolean(rawCmp.recordConsent, "enabled", "resources.cmp.recordConsent.enabled", issues);
      checkOptionalNullableString(rawCmp.recordConsent, "endpoint", "resources.cmp.recordConsent.endpoint", issues);
      checkOptionalBoolean(rawCmp.recordConsent, "loads", "resources.cmp.recordConsent.loads", issues);
      if (rawCmp.recordConsent.enabled === true) {
        if (
          typeof rawCmp.recordConsent.endpoint !== "string" ||
          !isSafeEndpointOrPath(rawCmp.recordConsent.endpoint, allowLocalHttp)
        ) {
          issues.push({
            path: "resources.cmp.recordConsent.endpoint",
            code: "INVALID_CONSENT_ENDPOINT",
            message: "recordConsent.endpoint must be a safe path or https:// URL when recordConsent.enabled is true",
          });
        }
      }
    }
  }

  if (rawCmp.banner !== undefined) {
    if (!isPlainObject(rawCmp.banner)) {
      issues.push({ path: "resources.cmp.banner", code: "INVALID_TYPE", message: "resources.cmp.banner must be an object" });
    } else {
      checkAllowedKeys(rawCmp.banner, new Set(["enabled", "reopen", "links", "text", "theme"]), "resources.cmp.banner", issues);
      checkOptionalBoolean(rawCmp.banner, "enabled", "resources.cmp.banner.enabled", issues);
      checkOptionalBoolean(rawCmp.banner, "reopen", "resources.cmp.banner.reopen", issues);
      if (rawCmp.banner.links !== undefined && !Array.isArray(rawCmp.banner.links)) {
        issues.push({ path: "resources.cmp.banner.links", code: "INVALID_TYPE", message: "resources.cmp.banner.links must be an array" });
      } else if (Array.isArray(rawCmp.banner.links)) {
        for (let i = 0; i < rawCmp.banner.links.length; i++) {
          const link = rawCmp.banner.links[i];
          const p = `resources.cmp.banner.links[${i}]`;
          if (!isPlainObject(link)) {
            issues.push({ path: p, code: "INVALID_BANNER_LINK", message: "banner link must be an object" });
            continue;
          }
          checkAllowedKeys(link, new Set(["label", "href"]), p, issues);
          if (typeof link.label !== "string" || link.label.trim().length === 0 || link.label.length > 128) {
            issues.push({ path: `${p}.label`, code: "INVALID_BANNER_LINK", message: "banner link label must be a non-empty string" });
          }
          if (typeof link.href !== "string" || !isSafeLinkHref(link.href)) {
            issues.push({
              path: `${p}.href`,
              code: "UNSAFE_URL_SCHEME",
              message: `banner link href "${String(link.href)}" must be a relative path (/...) or https:// URL`,
            });
          }
        }
      }
      if (rawCmp.banner.text !== undefined) {
        validateBannerTextObject(rawCmp.banner.text, "resources.cmp.banner.text", issues);
      }
      if (rawCmp.banner.theme !== undefined) {
        if (!isPlainObject(rawCmp.banner.theme)) {
          issues.push({ path: "resources.cmp.banner.theme", code: "INVALID_TYPE", message: "resources.cmp.banner.theme must be an object" });
        } else {
          const theme = rawCmp.banner.theme;
          checkAllowedKeys(
            theme,
            new Set(["surface", "text", "accent", "onAccent", "radius", "font", "shadow", "zIndex"]),
            "resources.cmp.banner.theme",
            issues,
          );
          for (const field of ["surface", "text", "accent", "onAccent", "radius", "font", "shadow"] as const) {
            if (theme[field] !== undefined && !isSafeCssValue(theme[field])) {
              issues.push({
                path: `resources.cmp.banner.theme.${field}`,
                code: "UNSAFE_CSS_VALUE",
                message: `banner.theme.${field} contains forbidden CSS characters or directives`,
              });
            }
          }
          if (
            theme.zIndex !== undefined &&
            (typeof theme.zIndex !== "number" || !Number.isInteger(theme.zIndex) || theme.zIndex < 1 || theme.zIndex > 2147483647)
          ) {
            issues.push({
              path: "resources.cmp.banner.theme.zIndex",
              code: "INVALID_Z_INDEX",
              message: "banner.theme.zIndex must be an integer between 1 and 2147483647",
            });
          }
        }
      }
    }
  }

  if (issues.length > 0) {
    return { valid: false, issues, warnings, canonical: null };
  }

  const canonical = canonicalizePixelConfig(input as PixelConfigInput);
  if (typeof input.content_sha256 === "string" && input.content_sha256 !== canonical.content_sha256) {
    warnings.push({
      path: "content_sha256",
      code: "STALE_CONTENT_HASH",
      message: `content_sha256 differs from canonical digest ${canonical.content_sha256}`,
    });
  }

  return { valid: true, issues, warnings, canonical };
}

function resourceMap(doc: PixelConfigDocument): Map<string, unknown> {
  const { pixel, cmp } = doc.resources;
  const map = new Map<string, unknown>();
  map.set("pixel.core", {
    collector: pixel.collector,
    token: pixel.token,
    tenantId: pixel.tenantId,
    environment: pixel.environment,
    debug: pixel.debug,
    build: pixel.build,
    batchSize: pixel.batchSize,
    flushMs: pixel.flushMs,
    maxQueue: pixel.maxQueue,
    sessionMs: pixel.sessionMs,
    cookieDomain: pixel.cookieDomain,
  });
  map.set("pixel.shopify", pixel.shopify);
  map.set("pixel.ga4", pixel.ga4);
  map.set("pixel.hydrogen", pixel.hydrogen);
  map.set("pixel.inApp", pixel.inApp);
  map.set("pixel.inbox", pixel.inbox);
  for (const cp of pixel.customPixels) {
    map.set(`pixel.customPixels:${cp.key}`, cp);
  }
  map.set("cmp.core", {
    enabled: cmp.enabled,
    policyRevision: cmp.policyRevision,
    shop: cmp.shop,
    tenant: cmp.tenant,
    defaultRegion: cmp.defaultRegion,
  });
  for (const key of Object.keys(cmp.regionOverrides).sort()) {
    map.set(`cmp.regionOverrides:${key}`, cmp.regionOverrides[key]);
  }
  map.set("cmp.shopify", cmp.shopify);
  map.set("cmp.google", cmp.google);
  map.set("cmp.cookie", cmp.cookie);
  map.set("cmp.publish", cmp.publish);
  map.set("cmp.recordConsent", cmp.recordConsent);
  map.set("cmp.banner", cmp.banner);
  return map;
}

export function diffPixelConfig(
  currentInput: PixelConfigInput,
  desiredInput: PixelConfigInput,
  options: { prune?: boolean } = {},
): ConfigDiffPlan {
  const prune = options.prune === true;
  const current = canonicalizePixelConfig(currentInput);
  const desired = canonicalizePixelConfig(desiredInput);
  const curMap = resourceMap(current);
  const desMap = resourceMap(desired);
  const keys = [...new Set([...curMap.keys(), ...desMap.keys()])].sort();

  const changes: ConfigDiffChange[] = [];
  let create = 0;
  let update = 0;
  let del = 0;
  let unchanged = 0;

  for (const resource of keys) {
    const hasCur = curMap.has(resource);
    const hasDes = desMap.has(resource);
    const before = hasCur ? curMap.get(resource) : null;
    const after = hasDes ? desMap.get(resource) : null;
    if (!hasCur && hasDes) {
      create += 1;
      changes.push({ resource, action: "create", before: null, after });
    } else if (hasCur && !hasDes) {
      if (prune) {
        del += 1;
        changes.push({ resource, action: "delete", before, after: null });
      } else {
        unchanged += 1;
        changes.push({ resource, action: "unchanged", before, after: before });
      }
    } else if (canonicalJson(before) !== canonicalJson(after)) {
      update += 1;
      changes.push({ resource, action: "update", before, after });
    } else {
      unchanged += 1;
      changes.push({ resource, action: "unchanged", before, after });
    }
  }

  const reasons: string[] = [];
  let level: "low" | "medium" | "high" = "low";
  const elevate = (next: "medium" | "high", reason: string) => {
    reasons.push(reason);
    if (next === "high" || level === "low") level = next;
  };

  if (current.resources.cmp.policyRevision !== desired.resources.cmp.policyRevision) {
    elevate("high", "cmp.policyRevision change invalidates stored visitor consent choices");
  }
  if (current.resources.cmp.enabled && !desired.resources.cmp.enabled) {
    elevate("high", "cmp.enabled disabled turns off consent enforcement and banner");
  }
  const effectiveNext = buildEffectiveAppliedDocument(current, desired, prune);
  const affectedRegionKeys = [
    ...new Set([
      ...Object.keys(current.resources.cmp.regionOverrides),
      ...Object.keys(effectiveNext.resources.cmp.regionOverrides),
    ]),
  ].sort();
  for (const key of affectedRegionKeys) {
    const prevModel = effectiveModelForRegionKey(key, current.resources.cmp.regionOverrides);
    const nextModel = effectiveModelForRegionKey(key, effectiveNext.resources.cmp.regionOverrides);
    if (prevModel === "opt-in" && nextModel === "opt-out") {
      elevate("high", `cmp.regionOverrides.${key} relaxes effective consent model from opt-in to opt-out`);
    }
  }
  if (current.resources.pixel.collector !== desired.resources.pixel.collector) {
    elevate("medium", "pixel.collector endpoint changed");
  }
  if (canonicalJson(current.resources.cmp.recordConsent) !== canonicalJson(desired.resources.cmp.recordConsent)) {
    elevate("medium", "cmp.recordConsent audit endpoint configuration changed");
  }
  if (del > 0) {
    elevate("medium", `prune deletes ${del} resource(s)`);
  }

  const current_revision = revisionForDocument(current);
  const desired_revision = revisionForDocument(desired);
  const plan_hash = `sha256:${sha256Hex(
    canonicalJson({
      schema: PIXEL_CONFIG_SCHEMA_ID,
      current_revision,
      desired_revision,
      prune,
      changes: changes.filter((c) => c.action !== "unchanged"),
    }),
  )}`;

  return {
    schema: PIXEL_CONFIG_SCHEMA_ID,
    current_revision,
    desired_revision,
    plan_hash,
    prune,
    has_changes: create + update + del > 0,
    summary: { create, update, delete: del, unchanged },
    risk: { level, reasons },
    changes,
  };
}

function buildEffectiveAppliedDocument(
  current: PixelConfigDocument,
  desired: PixelConfigDocument,
  prune: boolean,
): PixelConfigDocument {
  if (prune) return desired;
  const mergedOverrides: Record<string, RegionOverrideValue> = {
    ...current.resources.cmp.regionOverrides,
    ...desired.resources.cmp.regionOverrides,
  };
  const customPixelMap = new Map<string, CustomPixelPolicyConfig>();
  for (const cp of current.resources.pixel.customPixels) customPixelMap.set(cp.key, cp);
  for (const cp of desired.resources.pixel.customPixels) customPixelMap.set(cp.key, cp);
  return canonicalizePixelConfig({
    schema: PIXEL_CONFIG_SCHEMA_ID,
    schema_version: PIXEL_CONFIG_SCHEMA_VERSION,
    resources: {
      pixel: {
        ...desired.resources.pixel,
        customPixels: [...customPixelMap.values()],
      },
      cmp: {
        ...desired.resources.cmp,
        regionOverrides: mergedOverrides,
      },
    },
  });
}

export class ConfigApplyError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 409) {
    super(`${code}: ${message}`);
    this.code = code;
    this.status = status;
  }
}

export function applyPixelConfig(
  currentInput: PixelConfigInput,
  desiredInput: PixelConfigInput,
  options: ApplyOptions = {},
): ConfigApplyReceipt {
  const dryRun = options.dryRun !== false;
  const prune = options.prune === true;
  const current = canonicalizePixelConfig(currentInput);
  const validated = validatePixelConfig(desiredInput);
  if (!validated.valid || !validated.canonical) {
    throw new ConfigApplyError(
      "CONFIG_INVALID",
      validated.issues.map((i) => `${i.path}: ${i.message}`).join("; "),
      400,
    );
  }
  const desired = validated.canonical;
  const plan = diffPixelConfig(current, desired, { prune });
  const currentRevision = revisionForDocument(current);

  if (options.expectedRevision && options.expectedRevision !== currentRevision) {
    throw new ConfigApplyError(
      "REVISION_MISMATCH",
      `expected revision ${options.expectedRevision} but current revision is ${currentRevision}`,
      409,
    );
  }

  if (options.expectedPlanHash && options.expectedPlanHash !== plan.plan_hash) {
    throw new ConfigApplyError(
      "PLAN_HASH_MISMATCH",
      `expected plan_hash ${options.expectedPlanHash} but computed ${plan.plan_hash}`,
      409,
    );
  }

  if (dryRun) {
    return {
      schema: PIXEL_CONFIG_SCHEMA_ID,
      dry_run: true,
      applied: false,
      revision: currentRevision,
      previous_revision: currentRevision,
      plan,
      config: current,
      rollback_snapshot: current,
    };
  }

  const next = buildEffectiveAppliedDocument(current, desired, prune);
  return {
    schema: PIXEL_CONFIG_SCHEMA_ID,
    dry_run: false,
    applied: true,
    revision: revisionForDocument(next),
    previous_revision: currentRevision,
    plan,
    config: next,
    rollback_snapshot: current,
  };
}

export function compileRuntimeConfigs(
  input: PixelConfigInput,
  options: { secrets?: Readonly<Record<string, string | undefined>>; allowProcessEnv?: boolean } = {},
): CompiledRuntimeConfigs {
  const validated = validatePixelConfig(input);
  if (!validated.valid || !validated.canonical) {
    throw new ConfigApplyError(
      "CONFIG_INVALID",
      validated.issues.map((i) => `${i.path}: ${i.message}`).join("; "),
      400,
    );
  }
  const doc = validated.canonical;
  const secrets = options.secrets ?? {};
  const allowProcessEnv = options.allowProcessEnv === true;
  const unresolvedSecretRefs: string[] = [];

  const lookup = (ref: SecretRef | null): string | undefined => {
    if (!ref) return undefined;
    const resolved = resolveSecretRef(ref, secrets, { allowProcessEnv });
    if (resolved === undefined) unresolvedSecretRefs.push(ref.$secretRef);
    return resolved;
  };

  const { pixel, cmp } = doc.resources;
  const pixelToken = lookup(pixel.token);
  const inAppCustomerToken = lookup(pixel.inApp.customerToken);
  const inboxCustomerToken = lookup(pixel.inbox.customerToken);
  const storefrontAccessToken = lookup(cmp.shopify.headless?.storefrontAccessToken ?? null);

  const pixelConfig = {
    collector: pixel.collector,
    ...(pixelToken !== undefined ? { token: pixelToken } : {}),
    tenantId: pixel.tenantId,
    environment: pixel.environment,
    debug: pixel.debug,
    build: pixel.build,
    batchSize: pixel.batchSize,
    flushMs: pixel.flushMs,
    maxQueue: pixel.maxQueue,
    sessionMs: pixel.sessionMs,
    ...(pixel.cookieDomain ? { cookieDomain: pixel.cookieDomain } : {}),
  };

  const shopifyConfig = {
    ...pixelConfig,
    encode: pixel.shopify.encode,
    currency: pixel.shopify.currency,
    publishStandard: pixel.shopify.publishStandard,
  };

  const headless = cmp.shopify.headless
    ? {
        ...(cmp.shopify.headless.headlessStorefront ? { headlessStorefront: true as const } : {}),
        ...(cmp.shopify.headless.checkoutRootDomain ? { checkoutRootDomain: cmp.shopify.headless.checkoutRootDomain } : {}),
        ...(cmp.shopify.headless.storefrontRootDomain ? { storefrontRootDomain: cmp.shopify.headless.storefrontRootDomain } : {}),
        ...(storefrontAccessToken !== undefined ? { storefrontAccessToken } : {}),
      }
    : undefined;

  const cmpConfig = {
    policyRevision: cmp.policyRevision,
    ...(cmp.shop ? { shop: cmp.shop } : {}),
    ...(cmp.tenant ? { tenant: cmp.tenant } : {}),
    ...(cmp.defaultRegion ? { region: cmp.defaultRegion } : {}),
    regionOverrides: structuredClone(cmp.regionOverrides),
    shopify: {
      install: cmp.shopify.install,
      mode: cmp.shopify.mode,
      forward: cmp.shopify.forward,
      ...(headless ? { headless } : {}),
    },
    google: cmp.google.enabled ? { waitForUpdate: cmp.google.waitForUpdate } : (false as const),
    cookie: {
      name: cmp.cookie.name,
      ...(cmp.cookie.domain ? { domain: cmp.cookie.domain } : {}),
      maxAgeDays: cmp.cookie.maxAgeDays,
    },
    publish: {
      tcf: cmp.publish.tcf,
      gpp: cmp.publish.gpp,
    },
    ...(cmp.recordConsent.enabled && cmp.recordConsent.endpoint
      ? { recordConsent: { endpoint: cmp.recordConsent.endpoint, loads: cmp.recordConsent.loads } }
      : {}),
    banner: cmp.banner.enabled
      ? {
          reopen: cmp.banner.reopen,
          links: cmp.banner.links.map((l) => ({ ...l })),
          text: structuredClone(cmp.banner.text),
        }
      : (false as const),
  };

  const { theme } = cmp.banner;
  const bannerCss = [
    ".archway-cmp {",
    `  --archway-cmp-surface: ${theme.surface};`,
    `  --archway-cmp-text: ${theme.text};`,
    `  --archway-cmp-accent: ${theme.accent};`,
    `  --archway-cmp-on-accent: ${theme.onAccent};`,
    `  --archway-cmp-radius: ${theme.radius};`,
    `  --archway-cmp-font: ${theme.font};`,
    `  --archway-cmp-shadow: ${theme.shadow};`,
    `  --archway-cmp-z: ${theme.zIndex};`,
    "}",
    "",
  ].join("\n");

  return {
    shopifyEnabled: pixel.shopify.enabled,
    cmpEnabled: cmp.enabled,
    pixelConfig,
    shopifyConfig,
    cmpConfig,
    hydrogenBusConfig: {
      enabled: pixel.hydrogen.installAnalyticsBus,
      bufferSize: pixel.hydrogen.bufferSize,
      shop: pixel.hydrogen.shop ? structuredClone(pixel.hydrogen.shop) : null,
    },
    ga4Config: { ...pixel.ga4 },
    inAppConfig: {
      enabled: pixel.inApp.enabled,
      ...(pixel.inApp.endpoint ? { endpoint: pixel.inApp.endpoint } : {}),
      ...(inAppCustomerToken !== undefined ? { customerToken: inAppCustomerToken } : {}),
    },
    inboxConfig: {
      enabled: pixel.inbox.enabled,
      ...(pixel.inbox.baseUrl ? { baseUrl: pixel.inbox.baseUrl } : {}),
      feedId: pixel.inbox.feedId,
      ...(inboxCustomerToken !== undefined ? { customerToken: inboxCustomerToken } : {}),
    },
    customPixels: structuredClone(pixel.customPixels),
    bannerCss,
    unresolvedSecretRefs: [...new Set(unresolvedSecretRefs)].sort(),
  };
}

export function getPixelConfigJsonSchema() {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: PIXEL_CONFIG_SCHEMA_URI,
    title: "Archway Pixel & CMP Declarative Configuration (archway.pixel.config.v1)",
    type: "object",
    additionalProperties: false,
    required: ["schema", "schema_version", "resources"],
    $defs: {
      SecretRef: {
        type: "object",
        additionalProperties: false,
        required: ["$secretRef"],
        properties: {
          $secretRef: {
            type: "string",
            pattern: SECRET_REF_PATTERN.source,
            description: "Structured secret locator (env:, custody:, vault:, or doppler:). Raw secret strings are rejected.",
          },
        },
      },
      NullableSecretRef: {
        anyOf: [{ $ref: "#/$defs/SecretRef" }, { type: "null" }],
      },
      ConsentModel: {
        type: "string",
        enum: ["opt-in", "opt-out"],
      },
      RegionOverride: {
        anyOf: [
          { $ref: "#/$defs/ConsentModel" },
          {
            type: "object",
            additionalProperties: false,
            properties: {
              id: { type: "string", minLength: 1, maxLength: 64 },
              model: { $ref: "#/$defs/ConsentModel" },
              locale: { type: "string", minLength: 2, maxLength: 16 },
              defaults: {
                type: "object",
                additionalProperties: false,
                properties: {
                  analytics: { type: "boolean" },
                  marketing: { type: "boolean" },
                  preferences: { type: "boolean" },
                  saleOfData: { type: "boolean" },
                },
              },
            },
          },
        ],
      },
    },
    properties: {
      schema: { const: PIXEL_CONFIG_SCHEMA_ID },
      schema_version: { const: PIXEL_CONFIG_SCHEMA_VERSION },
      content_sha256: { type: "string", pattern: "^[0-9a-f]{64}$" },
      resources: {
        type: "object",
        additionalProperties: false,
        required: ["pixel", "cmp"],
        properties: {
          pixel: {
            type: "object",
            additionalProperties: false,
            required: ["collector"],
            properties: {
              collector: { type: "string", minLength: 1 },
              token: { $ref: "#/$defs/NullableSecretRef" },
              tenantId: { type: "string", minLength: 1, maxLength: 128 },
              environment: { type: "string", enum: ["test", "preview", "production"] },
              debug: { type: "boolean" },
              build: { type: "string", minLength: 1, maxLength: 128 },
              batchSize: { type: "integer", minimum: 1, maximum: 500 },
              flushMs: { type: "integer", minimum: 100, maximum: 60000 },
              maxQueue: { type: "integer", minimum: 10, maximum: 2000 },
              sessionMs: { type: "integer", minimum: 60000, maximum: 86400000 },
              cookieDomain: { type: ["string", "null"] },
              shopify: {
                type: "object",
                additionalProperties: false,
                properties: {
                  enabled: { type: "boolean" },
                  encode: { type: "string", enum: ["engine", "archway"] },
                  currency: { type: "string", enum: [...ISO_4217_CODES] },
                  publishStandard: { type: "boolean" },
                },
              },
              ga4: {
                type: "object",
                additionalProperties: false,
                properties: {
                  outboundDataLayer: { type: "boolean" },
                  inboundDataLayerSource: { type: "boolean" },
                },
              },
              hydrogen: {
                type: "object",
                additionalProperties: false,
                properties: {
                  installAnalyticsBus: { type: "boolean" },
                  bufferSize: { type: "integer", minimum: 10, maximum: 5000 },
                  shop: {
                    anyOf: [
                      { type: "null" },
                      {
                        type: "object",
                        additionalProperties: false,
                        required: ["channel", "shopId", "storefrontId"],
                        properties: {
                          channel: { const: "hydrogen" },
                          shopId: { type: "string", minLength: 1 },
                          storefrontId: { type: "string", minLength: 1 },
                        },
                      },
                      {
                        type: "object",
                        additionalProperties: false,
                        required: ["channel", "shopId"],
                        properties: {
                          channel: { const: "headless" },
                          shopId: { type: "string", minLength: 1 },
                        },
                      },
                    ],
                  },
                },
              },
              inApp: {
                type: "object",
                additionalProperties: false,
                properties: {
                  enabled: { type: "boolean" },
                  endpoint: { type: ["string", "null"] },
                  customerToken: { $ref: "#/$defs/NullableSecretRef" },
                },
              },
              inbox: {
                type: "object",
                additionalProperties: false,
                properties: {
                  enabled: { type: "boolean" },
                  baseUrl: { type: ["string", "null"] },
                  feedId: { type: "string", minLength: 1, maxLength: 64 },
                  customerToken: { $ref: "#/$defs/NullableSecretRef" },
                },
              },
              customPixels: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["key", "name", "enabled", "permissions"],
                  properties: {
                    key: { type: "string", pattern: RESOURCE_KEY_PATTERN.source },
                    name: { type: "string", minLength: 1, maxLength: 128 },
                    enabled: { type: "boolean" },
                    permissions: {
                      type: "object",
                      additionalProperties: false,
                      required: ["analytics", "marketing", "preferences", "saleOfData"],
                      properties: {
                        analytics: { type: "boolean" },
                        marketing: { type: "boolean" },
                        preferences: { type: "boolean" },
                        saleOfData: { type: "string", enum: ["enabled", "disabled", "ldu"] },
                      },
                    },
                  },
                },
              },
            },
          },
          cmp: {
            type: "object",
            additionalProperties: false,
            required: ["policyRevision"],
            properties: {
              enabled: { type: "boolean" },
              policyRevision: { type: "string", minLength: 1, maxLength: 64 },
              shop: { type: ["string", "null"] },
              tenant: { type: ["string", "null"] },
              defaultRegion: { type: ["string", "null"], pattern: REGION_KEY_PATTERN.source },
              regionOverrides: {
                type: "object",
                additionalProperties: false,
                patternProperties: {
                  [REGION_KEY_PATTERN.source]: { $ref: "#/$defs/RegionOverride" },
                },
              },
              shopify: {
                type: "object",
                additionalProperties: false,
                properties: {
                  install: { type: "boolean" },
                  mode: { type: "string", enum: ["wrap", "replace"] },
                  forward: { type: "boolean" },
                  headless: {
                    anyOf: [
                      { type: "null" },
                      {
                        type: "object",
                        additionalProperties: false,
                        properties: {
                          headlessStorefront: { type: "boolean" },
                          checkoutRootDomain: { type: ["string", "null"] },
                          storefrontRootDomain: { type: ["string", "null"] },
                          storefrontAccessToken: { $ref: "#/$defs/NullableSecretRef" },
                        },
                      },
                    ],
                  },
                },
              },
              google: {
                type: "object",
                additionalProperties: false,
                properties: {
                  enabled: { type: "boolean" },
                  waitForUpdate: { type: "integer", minimum: 50, maximum: 10000 },
                },
              },
              cookie: {
                type: "object",
                additionalProperties: false,
                properties: {
                  name: { type: "string", pattern: COOKIE_NAME_PATTERN.source },
                  domain: { type: ["string", "null"] },
                  maxAgeDays: { type: "integer", minimum: 1, maximum: 395 },
                },
              },
              publish: {
                type: "object",
                additionalProperties: false,
                properties: {
                  tcf: { type: "boolean" },
                  gpp: { type: "boolean" },
                },
              },
              recordConsent: {
                type: "object",
                additionalProperties: false,
                properties: {
                  enabled: { type: "boolean" },
                  endpoint: { type: ["string", "null"] },
                  loads: { type: "boolean" },
                },
              },
              banner: {
                type: "object",
                additionalProperties: false,
                properties: {
                  enabled: { type: "boolean" },
                  reopen: { type: "boolean" },
                  links: {
                    type: "array",
                    items: {
                      type: "object",
                      additionalProperties: false,
                      required: ["label", "href"],
                      properties: {
                        label: { type: "string", minLength: 1, maxLength: 128 },
                        href: { type: "string", minLength: 1, maxLength: 512 },
                      },
                    },
                  },
                  text: { type: "object" },
                  theme: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      surface: { type: "string" },
                      text: { type: "string" },
                      accent: { type: "string" },
                      onAccent: { type: "string" },
                      radius: { type: "string" },
                      font: { type: "string" },
                      shadow: { type: "string" },
                      zIndex: { type: "integer", minimum: 1, maximum: 2147483647 },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}
