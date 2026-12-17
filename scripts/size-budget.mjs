// Size budgets, run from a package directory (`pnpm size` runs every package's). Each row is reported on its own and each is strict, and CI fails when one is over.
// A budget is the size measured on 2026-12-06 plus a small margin (about 3%, rounded up to 64 B), so growth of a few hundred bytes is a visible, reviewed change.
// Measured sizes that day, gzip level 9, and the budgets:
//   pixel core    iife (script build)            5652 B -> 5888 B      pixel core    esm (import { init })          5556 B -> 5824 B
//   pixel shopify iife (core + Shopify layer)   10550 B -> 10880 B     pixel shopify esm (import { initShopify })   9573 B -> 9856 B
//   cmp           iife (script build)           11117 B -> 11456 B
// 2026-12-17 (atomic touches and ad ids): the four pixel rows measure 7673, 7580, 12776 and 11770 B, from 5879, 5791, 10851 and 9849 B before (one stored record for the session and its touches,
//   one matching rule, events moved as new objects, the consent read again when the page comes back and before each event). Budgets are 7680, 7616, 12800 and 11776 B: each the measured size rounded up to the next 64 B step. The cmp row measures 11644 B (11117 B on 2026-12-06): one read of the shared consent cookie before every read of the state and every save, with its merge rules, raised from 11456 to 11648 B.
// 2026-12-17 (page address): every path that leaves the page goes through the one cut rule, the title is dropped with a cut path, and the real path stays on the page for in-app targeting. The pixel rows measure 7717, 7615, 12816 and 11813 B.
//   Budgets are 7744, 7616 (unchanged), 12864 and 11840 B: one 64 B step more for the three rows that went over.
// The ESM rows bundle the built package (dist/) with esbuild, tree-shaken and minified, the way an app that imports one function pays for it.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const gzip = (buffer) => gzipSync(buffer, { level: 9 }).length;
const esm = async (contents) => (await build({ stdin: { contents, resolveDir: process.cwd() }, bundle: true, minify: true, format: "esm", write: false, target: "es2022", logLevel: "silent" })).outputFiles[0].contents;
const name = JSON.parse(readFileSync("package.json", "utf8")).name;

const rows = {
  "@archwayai/pixel": async () => [
    { group: "core", label: "iife (plain <script>)", budget: 7744, bytes: gzip(readFileSync("dist/archway-pixel.global.js")) },
    { group: "core", label: "esm (import { init })", budget: 7616, bytes: gzip(await esm('export { init } from "./dist/index.js";')) },
    { group: "shopify", label: "iife (plain <script>, core + Shopify layer)", budget: 12864, bytes: gzip(readFileSync("dist/archway-pixel-shopify.global.js")) },
    { group: "shopify", label: "esm (import { initShopify })", budget: 11840, bytes: gzip(await esm('export { initShopify } from "./dist/shopify/index.js";')) },
  ],
  "@archwayai/cmp": async () => [
    { group: "cmp", label: "iife (plain <script>)", budget: 11648, bytes: gzip(readFileSync("dist/archway-cmp.global.js")) },
  ],
}[name];
if (!rows) throw new Error(`no size budget for ${name}`);

let failed = false;
for (const { group, label, budget, bytes } of await rows()) {
  const ok = bytes <= budget;
  failed ||= !ok;
  console.log(`${ok ? "ok  " : "FAIL"} ${group.padEnd(7)} ${label}: ${bytes} B gzip (budget ${budget} B)`);
}
process.exit(failed ? 1 : 0);
