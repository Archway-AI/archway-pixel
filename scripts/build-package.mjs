// Builds one package: ESM entries with shared chunks (esbuild), optional minified IIFE for plain <script> use, and .d.ts files (tsc).
// Usage (from a package dir): node ../../scripts/build-package.mjs <pixel|cmp|config>
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const name = process.argv[2];
const cwd = process.cwd();
const entries = {
  pixel: {
    platform: "browser",
    esm: ["src/index.ts", "src/ga4.ts", "src/plugins.ts", "src/in-app.ts", "src/shopify/index.ts", "src/hydrogen/index.ts", "src/react.tsx"],
    iife: [
      { entry: "src/global.ts", name: "ArchwayPixel", file: "archway-pixel.global.js", selfAssign: true },
      { entry: "src/shopify/global.ts", name: "ArchwayPixelShopify", file: "archway-pixel-shopify.global.js", selfAssign: true },
    ],
  },
  cmp: {
    platform: "browser",
    esm: ["src/index.ts", "src/react.tsx", "src/tcf.ts", "src/regions.ts", "src/adapters.ts"],
    iife: [{ entry: "src/global.ts", name: "ArchwayCMP", file: "archway-cmp.global.js" }],
  },
  config: {
    platform: "node",
    esm: ["src/index.ts", "src/http.ts", "src/mcp.ts", "src/cli.ts", "src/cli-main.ts", "src/devex.ts"],
    iife: [],
  },
}[name];
if (!entries) throw new Error(`unknown package ${name}`);

rmSync("dist", { recursive: true, force: true });
const common = { bundle: true, target: "es2022", platform: entries.platform, legalComments: "none", logLevel: "warning" };
await build({
  ...common,
  entryPoints: entries.esm.filter((f) => existsSync(f)),
  outdir: "dist",
  format: "esm",
  splitting: true,
  minify: false,
  jsx: "automatic",
  external: ["react", "react/jsx-runtime", "@shopify/hydrogen", "@archwayai/pixel", "@archwayai/cmp"],
});
for (const i of entries.iife.filter((x) => existsSync(x.entry))) {
  await build({ ...common, entryPoints: [i.entry], outfile: `dist/${i.file}`, format: "iife", ...(i.selfAssign ? {} : { globalName: i.name }), minify: true });
}
if (name === "config" && existsSync("dist/cli-main.js")) chmodSync("dist/cli-main.js", 0o755);
execFileSync("pnpm", ["exec", "tsc", "-p", "tsconfig.build.json"], { stdio: "inherit", cwd });
if (existsSync("scripts/emit-schema.mjs")) await import(resolve(cwd, "scripts/emit-schema.mjs"));
writeFileSync("dist/.built", new Date().toISOString());
