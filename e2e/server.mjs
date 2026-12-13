// A tiny first-party shop for the page test: serves the fixture page and the built bundles, and plays the collector and the consent-record endpoint.
// The "edge" is simulated here: the region comes from a request header (x-vercel-ip-country / x-vercel-ip-country-region) and is written into the HTML.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const files = {
  "/pixel.js": [resolve(root, "packages/pixel/dist/archway-pixel-shopify.global.js"), "text/javascript"],
  "/cmp.js": [resolve(root, "packages/cmp/dist/archway-cmp.global.js"), "text/javascript"],
  "/cmp.css": [resolve(root, "packages/cmp/dist/archway-cmp.css"), "text/css"],
};
const collected = [];
const consents = [];

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/health") return void res.end("ok");
  if (url.pathname === "/__state") { res.setHeader("content-type", "application/json"); return void res.end(JSON.stringify({ collected, consents })); }
  if (url.pathname === "/__reset") { collected.length = 0; consents.length = 0; return void res.end("reset"); }
  if (files[url.pathname]) { res.setHeader("content-type", files[url.pathname][1]); return void res.end(readFileSync(files[url.pathname][0])); }
  if (url.pathname === "/api/collect" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => { collected.push({ body: JSON.parse(body), at: Date.now() }); res.statusCode = 202; res.setHeader("content-type", "application/json"); res.end('{"accepted":1}'); });
    return;
  }
  if (url.pathname === "/api/consent" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => { consents.push(JSON.parse(body)); res.statusCode = 202; res.end("{}"); });
    return;
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const region = { country: req.headers["x-vercel-ip-country"] ?? "", province: req.headers["x-vercel-ip-country-region"] ?? "" };
    const html = readFileSync(resolve(import.meta.dirname, "fixtures/index.html"), "utf8").replace("__REGION__", JSON.stringify(region));
    res.setHeader("content-type", "text/html");
    return void res.end(html);
  }
  res.statusCode = 404;
  res.end("not found");
});
server.listen(4173, "127.0.0.1");
