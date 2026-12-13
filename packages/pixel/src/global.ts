// The <script> build: `ArchwayPixel.init(...)`, or no code at all when the tag carries data attributes:
//   <script src="/archway-pixel.js" data-collector="/api/collect" data-token="..." defer></script>
import { getPixel, init } from "./index.ts";

const self = document.currentScript as HTMLScriptElement | null;
const api = { init, getPixel };
(globalThis as unknown as { ArchwayPixel: typeof api }).ArchwayPixel = api;
if (self?.dataset.collector) init({ collector: self.dataset.collector, token: self.dataset.token, tenantId: self.dataset.tenant, build: self.dataset.build });
export { getPixel, init };
