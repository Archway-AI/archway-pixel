// The <script> build of the core plus the Shopify layer: `ArchwayPixelShopify.init(...)`, or no code at all when the tag carries data attributes:
//   <script src="/archway-pixel-shopify.js" data-collector="/api/collect" data-token="..." defer></script>
// Then `ArchwayPixelShopify.analytics.subscribe(...)` and `.publish(...)` behave as Shopify's customer-events API, and `track`, `page` and `identify` are the core verbs.
import { initShopify, runCustomPixel } from "./index.ts";
import type { CustomPixelOptions, ShopifyConfig } from "./index.ts";

type Started = ReturnType<typeof initShopify>;
let current: Started | undefined;
const need = (): Started => { if (!current) throw new Error("ArchwayPixelShopify.init() has not run"); return current; };

const api = {
  init(config: ShopifyConfig): Started {
    current?.analytics.destroy();
    return (current = initShopify(config));
  },
  get pixel() { return current?.pixel; },
  get analytics() { return current?.analytics; },
  track: ((...args: Parameters<Started["pixel"]["track"]>) => (need().pixel.track as (...a: unknown[]) => unknown)(...args)) as Started["pixel"]["track"],
  custom: (...args: Parameters<Started["pixel"]["custom"]>) => need().pixel.custom(...args),
  page: (...args: Parameters<Started["pixel"]["page"]>) => need().pixel.page(...args),
  identify: (...args: Parameters<Started["pixel"]["identify"]>) => need().pixel.identify(...args),
  publish: ((...args: unknown[]) => (need().analytics.publish as (...a: unknown[]) => void)(...args)) as Started["analytics"]["publish"],
  /** Runs a Shopify-style custom pixel (not sandboxed; see the README). */
  runCustomPixel: (pixel: Parameters<typeof runCustomPixel>[0], options: Omit<CustomPixelOptions, "analytics"> = {}) => runCustomPixel(pixel, { ...options, analytics: need().analytics }),
};
(globalThis as unknown as { ArchwayPixelShopify: typeof api }).ArchwayPixelShopify = api;

const self = document.currentScript as HTMLScriptElement | null;
if (self?.dataset.collector) api.init({ collector: self.dataset.collector, token: self.dataset.token, tenantId: self.dataset.tenant, build: self.dataset.build, encode: self.dataset.encode === "archway" ? "archway" : "engine" });
export { api };
