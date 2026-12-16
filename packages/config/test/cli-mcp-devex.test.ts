import { PassThrough } from "node:stream";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PIXEL_MCP_TOOLS, sha256Hex } from "../src/index.ts";
import { runPixelCli } from "../src/cli.ts";
import {
  auditPixelPermissions,
  importShopifyPrivacyConfig,
  initPixelAgentPack,
  verifyPixelAgentPack,
} from "../src/devex.ts";
import { handleMcpJsonRpcRequest, runStdioMcpServer } from "../src/mcp.ts";

const tempDirs: string[] = [];
function makeTmpDir(prefix = "archway-pixel-cfg-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("DevEx agent pack init, verify, permissions audit, and Shopify importer", () => {
  it("scaffolds a valid starter pack with safe special-character brand escaping and verifies cleanly", () => {
    const root = makeTmpDir();
    const packDir = join(root, "brand-pack");
    const initRes = initPixelAgentPack(packDir, { brand: 'Acme "Roast" $& Goods' });
    expect(initRes.ok).toBe(true);
    expect(initRes.files.length).toBeGreaterThanOrEqual(9);

    const cfg = JSON.parse(readFileSync(join(packDir, "config.json"), "utf8")) as {
      resources: { pixel: { tenantId: string }; cmp: { banner: { text: { title: string } } } };
    };
    expect(cfg.resources.pixel.tenantId).toBe("acme-roast-goods");
    expect(cfg.resources.cmp.banner.text.title).toContain('Acme "Roast" $& Goods');

    const verify = verifyPixelAgentPack(packDir);
    expect(verify.ok).toBe(true);
    expect(verify.issues).toEqual([]);
  });

  it("refuses init --force on symlinks or unmanaged files", () => {
    const root = makeTmpDir();
    const target = join(root, "existing");
    initPixelAgentPack(target);
    writeFileSync(join(target, "unmanaged-notes.txt"), "keep me\n", "utf8");

    const unmanaged = initPixelAgentPack(target, { force: true });
    expect(unmanaged.ok).toBe(false);
    expect(unmanaged.code).toBe("TARGET_CONTAINS_UNMANAGED_FILES");

    const symTarget = join(root, "symlink-target");
    symlinkSync(target, symTarget);
    const symRes = initPixelAgentPack(symTarget, { force: true });
    expect(symRes.ok).toBe(false);
    expect(symRes.code).toBe("SYMLINK_FORBIDDEN");
  });

  it("catches tampered checksums, symlinks, invalid manifest files, raw secrets, and permission/mcp drift", () => {
    const root = makeTmpDir();
    const packDir = join(root, "pack");
    initPixelAgentPack(packDir);

    writeFileSync(join(packDir, "AGENTS.md"), "# Tampered\n", "utf8");
    const tampered = verifyPixelAgentPack(packDir);
    expect(tampered.ok).toBe(false);
    expect(tampered.issues.some((i) => i.code === "CHECKSUM_MISMATCH")).toBe(true);

    const symDir = join(root, "pack-sym");
    initPixelAgentPack(symDir);
    symlinkSync(join(symDir, "AGENTS.md"), join(symDir, "link.md"));
    const symCheck = verifyPixelAgentPack(symDir);
    expect(symCheck.ok).toBe(false);
    expect(symCheck.issues.some((i) => i.code === "SYMLINK_FORBIDDEN")).toBe(true);

    const badPermsDir = join(root, "pack-perms");
    initPixelAgentPack(badPermsDir);
    writeFileSync(
      join(badPermsDir, "permissions.json"),
      JSON.stringify({ schema: "archway.permissions.v1", default_policy: "allow", allow: ["*"] }, null, 2),
      "utf8",
    );
    const audit = auditPixelPermissions(badPermsDir);
    expect(audit.ok).toBe(false);
    expect(audit.issues.some((i) => i.code === "DEFAULT_POLICY_NOT_DENY")).toBe(true);
    expect(audit.issues.some((i) => i.code === "WILDCARD_PERMISSION_FORBIDDEN")).toBe(true);

    const secretManifestDir = join(root, "pack-secret-manifest");
    initPixelAgentPack(secretManifestDir);
    const manifest = JSON.parse(readFileSync(join(secretManifestDir, "archway.manifest.json"), "utf8")) as Record<string, unknown>;
    manifest.note = "shpat_1234567890abcdef1234567890";
    writeFileSync(join(secretManifestDir, "archway.manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
    const secretRes = verifyPixelAgentPack(secretManifestDir);
    expect(secretRes.ok).toBe(false);
    expect(secretRes.issues.some((i) => i.code === "RAW_SECRET_FORBIDDEN")).toBe(true);

    const secretEvalMetaDir = join(root, "pack-secret-eval-meta");
    initPixelAgentPack(secretEvalMetaDir);
    const evalPath = join(secretEvalMetaDir, "evals/config-pack-evals.json");
    const evalDoc = JSON.parse(readFileSync(evalPath, "utf8")) as Record<string, unknown>;
    evalDoc.note = "shpat_1234567890abcdef1234567890";
    const evalText = `${JSON.stringify(evalDoc, null, 2)}\n`;
    writeFileSync(evalPath, evalText, "utf8");
    const evalManifestPath = join(secretEvalMetaDir, "archway.manifest.json");
    const evalManifest = JSON.parse(readFileSync(evalManifestPath, "utf8")) as { files: Record<string, string> };
    evalManifest.files["evals/config-pack-evals.json"] = `sha256:${sha256Hex(evalText)}`;
    writeFileSync(evalManifestPath, `${JSON.stringify(evalManifest, null, 2)}\n`, "utf8");
    const evalMetaRes = verifyPixelAgentPack(secretEvalMetaDir);
    expect(evalMetaRes.ok).toBe(false);
    expect(evalMetaRes.issues.some((i) => i.code === "RAW_SECRET_FORBIDDEN")).toBe(true);

    const badFilesManifestDir = join(root, "pack-bad-files");
    initPixelAgentPack(badFilesManifestDir);
    writeFileSync(
      join(badFilesManifestDir, "archway.manifest.json"),
      JSON.stringify({ schema: "archway.agent_pack.v1", files: ["not-a-map"] }),
      "utf8",
    );
    const badFilesRes = verifyPixelAgentPack(badFilesManifestDir);
    expect(badFilesRes.ok).toBe(false);
    expect(badFilesRes.issues.some((i) => i.code === "INVALID_MANIFEST_FILES")).toBe(true);

    const missing = verifyPixelAgentPack(join(root, "does-not-exist"));
    expect(missing.ok).toBe(false);
    expect(missing.issues.some((i) => i.code === "PACK_DIR_INVALID")).toBe(true);
  });

  it("imports a Shopify privacy and web-pixel export offline, redacting raw tokens and tracking nested unmapped fields", () => {
    const legacy = {
      shop: "northwind-goods.myshopify.com",
      collectorUrl: "https://shop.northwind.example/api/collect",
      storefrontAccessToken: "shpat_abcdef1234567890abcdef1234",
      currency: "CAD",
      cookieDomain: ".northwind.example",
      customerPrivacy: {
        policyRevision: "2026-12-shopify",
        regionOverrides: { "CA-QC": "opt-in", US: "opt-out" },
        googleConsentMode: { enabled: true, waitForUpdate: 750 },
        legacyBannerCssClass: "old-theme-banner",
      },
      webPixels: [
        {
          id: "meta-capi-bridge",
          name: "Meta Bridge",
          enabled: true,
          customer_privacy: { analytics: true, marketing: true, preferences: false, sale_of_data: "ldu" },
          unsupportedPixelHook: true,
        },
      ],
      unknownRootSetting: 42,
    };

    const imported = importShopifyPrivacyConfig(legacy);
    expect(imported.ok).toBe(true);
    expect(imported.config).not.toBeNull();
    expect(imported.config!.resources.pixel.shopify.currency).toBe("CAD");
    expect(imported.config!.resources.cmp.policyRevision).toBe("2026-12-shopify");
    expect(imported.config!.resources.cmp.shopify.headless?.storefrontAccessToken).toEqual({
      $secretRef: "env:SHOPIFY_STOREFRONT_ACCESS_TOKEN",
    });
    expect(imported.config!.resources.pixel.customPixels[0]?.permissions.saleOfData).toBe("ldu");
    expect(imported.warnings.some((w) => w.code === "RAW_SECRET_REDACTED")).toBe(true);
    expect(imported.unmapped_fields).toEqual(
      expect.arrayContaining([
        "unknownRootSetting",
        "customerPrivacy.legacyBannerCssClass",
        "webPixels[0].unsupportedPixelHook",
      ]),
    );
  });

  it("verifies the committed repository starter agent-pack cleanly", () => {
    const repoAgentPack = resolve(process.cwd(), "../../agent-pack");
    const result = verifyPixelAgentPack(repoAgentPack);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
  });
});

describe("CLI and stdio MCP server", () => {
  it("runs config validate, diff/drift exit codes (0 vs 2), dry-run/confirmed apply, compile, and fail-closed import", async () => {
    const dir = makeTmpDir();
    const packDir = join(dir, "pack");
    const initCli = await runPixelCli(["init", packDir, "--brand", "Harbor Craft"]);
    expect(initCli.exitCode).toBe(0);

    const configPath = join(packDir, "config.json");
    const stagingPath = join(packDir, "overlays/staging.json");
    const statePath = join(dir, "live-state.json");

    const val = await runPixelCli(["config", "validate", configPath, "--overlay", stagingPath]);
    expect(val.exitCode).toBe(0);
    expect(JSON.parse(val.stdout).valid).toBe(true);

    const drift1 = await runPixelCli(["config", "drift", configPath, "--current", statePath]);
    expect(drift1.exitCode).toBe(2);
    const planHash = (JSON.parse(drift1.stdout) as { plan_hash: string }).plan_hash;

    const dryApply = await runPixelCli(["config", "apply", configPath, "--current", statePath]);
    expect(dryApply.exitCode).toBe(0);
    expect(existsSync(statePath)).toBe(false);

    const missingHash = await runPixelCli(["config", "apply", configPath, "--current", statePath, "--confirm"]);
    expect(missingHash.exitCode).toBe(1);
    expect(JSON.parse(missingHash.stdout).error.code).toBe("PLAN_HASH_REQUIRED");

    const liveApply = await runPixelCli([
      "config",
      "apply",
      configPath,
      "--current",
      statePath,
      "--confirm",
      "--plan-hash",
      planHash,
    ]);
    expect(liveApply.exitCode).toBe(0);
    expect(JSON.parse(liveApply.stdout).applied).toBe(true);
    expect(existsSync(statePath)).toBe(true);

    const drift2 = await runPixelCli(["config", "drift", configPath, "--current", statePath]);
    expect(drift2.exitCode).toBe(0);

    const cssOut = await runPixelCli(["config", "compile", configPath, "--format", "css"]);
    expect(cssOut.exitCode).toBe(0);
    expect(cssOut.stdout).toContain("--archway-cmp-accent:");

    const verifyCli = await runPixelCli(["pack", "verify", packDir]);
    expect(verifyCli.exitCode).toBe(0);
    expect(JSON.parse(verifyCli.stdout).ok).toBe(true);

    const badExportPath = join(dir, "bad-shopify.json");
    const badOutPath = join(dir, "should-not-exist.json");
    writeFileSync(badExportPath, JSON.stringify({ currency: "XXX" }), "utf8");
    const badImport = await runPixelCli(["config", "import", "shopify", badExportPath, "--out", badOutPath]);
    expect(badImport.exitCode).toBe(1);
    expect(existsSync(badOutPath)).toBe(false);
    expect(JSON.parse(badImport.stdout).error.code).toBe("CONFIG_IMPORT_INVALID");
  });

  it("handles MCP JSON-RPC initialize, tools/list, and guarded tools/call over single tool registry", async () => {
    const dir = makeTmpDir();
    const packDir = join(dir, "pack");
    initPixelAgentPack(packDir);
    const config = JSON.parse(readFileSync(join(packDir, "config.json"), "utf8")) as Record<string, unknown>;

    const initMsg = await handleMcpJsonRpcRequest({ jsonrpc: "2.0", id: 1, method: "initialize" });
    expect(initMsg?.result).toMatchObject({ serverInfo: { name: "archway-pixel" } });

    const listMsg = await handleMcpJsonRpcRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const listedTools = (listMsg?.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
    expect(listedTools).toEqual(PIXEL_MCP_TOOLS.map((t) => t.name));

    const diffMsg = await handleMcpJsonRpcRequest({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "pixel_config_diff", arguments: { desired: config } },
    });
    const diffPayload = JSON.parse(
      ((diffMsg?.result as { content: Array<{ text: string }> }).content[0]!).text,
    ) as { plan_hash: string };
    expect(diffPayload.plan_hash).toMatch(/^sha256:/);

    const unconfirmedApply = await handleMcpJsonRpcRequest({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "pixel_config_apply", arguments: { desired: config, dry_run: false } },
    });
    expect((unconfirmedApply?.result as { isError?: boolean }).isError).toBe(true);

    const verifyMsg = await handleMcpJsonRpcRequest({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "pixel_pack_verify", arguments: { dir: packDir } },
    });
    const verifyPayload = JSON.parse(
      ((verifyMsg?.result as { content: Array<{ text: string }> }).content[0]!).text,
    ) as { ok: boolean };
    expect(verifyPayload.ok).toBe(true);
  });

  it("streams newline-delimited JSON-RPC over stdio and handles parse errors, invalid requests, and notifications", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks: string[] = [];
    output.on("data", (chunk: Buffer) => chunks.push(chunk.toString("utf8")));

    const done = runStdioMcpServer(input, output);
    input.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    input.write("{not-valid-json\n");
    input.write("null\n");
    input.write("{}\n");
    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "ping" })}\n`);
    input.end();
    await done;

    const lines = chunks.join("").trim().split("\n").map((line) => JSON.parse(line) as { id: unknown; error?: { code: number }; result?: unknown });
    expect(lines).toHaveLength(4);
    expect(lines[0]?.error?.code).toBe(-32700);
    expect(lines[1]?.error?.code).toBe(-32600);
    expect(lines[2]?.error?.code).toBe(-32600);
    expect(lines[3]?.id).toBe(7);
    expect(lines[3]?.result).toEqual({});
  });

  it("uses ARCHWAY_PIXEL_CONFIG default state, enforces authoritative file reads on apply, and never leaks process.env in MCP compile", async () => {
    const dir = makeTmpDir();
    const packDir = join(dir, "pack");
    initPixelAgentPack(packDir);
    const stateFile = join(packDir, "config.json");

    process.env.ARCHWAY_TEST_SENSITIVE_SECRET = "super-secret-env-value-do-not-leak";
    try {
      const cfg = JSON.parse(readFileSync(stateFile, "utf8")) as {
        resources: { pixel: { token: { $secretRef: string }; build: string } };
      };
      const cfgWithEnvSecret = structuredClone(cfg);
      cfgWithEnvSecret.resources.pixel.token = { $secretRef: "env:ARCHWAY_TEST_SENSITIVE_SECRET" };

      const compileRes = await handleMcpJsonRpcRequest(
        {
          jsonrpc: "2.0",
          id: 10,
          method: "tools/call",
          params: { name: "pixel_config_compile", arguments: { config: cfgWithEnvSecret } },
        },
        { defaultConfigPath: stateFile },
      );
      const compiledText = ((compileRes?.result as { content: Array<{ text: string }> }).content[0]!).text;
      expect(compiledText).not.toContain("super-secret-env-value-do-not-leak");
      expect(JSON.parse(compiledText).unresolvedSecretRefs).toContain("env:ARCHWAY_TEST_SENSITIVE_SECRET");

      const exportRes = await handleMcpJsonRpcRequest(
        { jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "pixel_config_export", arguments: {} } },
        { defaultConfigPath: stateFile },
      );
      const exported = JSON.parse(
        ((exportRes?.result as { content: Array<{ text: string }> }).content[0]!).text,
      ) as { config: typeof cfg; revision: string };
      expect(exported.config.resources.pixel.build).toBe("2026.12.16");

      const staleSnapshot = structuredClone(exported.config);
      const nextDesired = structuredClone(exported.config);
      nextDesired.resources.pixel.build = "2026.12.18";
      const diffRes = await handleMcpJsonRpcRequest(
        {
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: { name: "pixel_config_diff", arguments: { desired: nextDesired } },
        },
        { defaultConfigPath: stateFile },
      );
      const planHash = (
        JSON.parse(((diffRes?.result as { content: Array<{ text: string }> }).content[0]!).text) as { plan_hash: string }
      ).plan_hash;

      const mutatedDisk = structuredClone(exported.config);
      mutatedDisk.resources.pixel.build = "2026.12.17";
      writeFileSync(stateFile, `${JSON.stringify(mutatedDisk, null, 2)}\n`, "utf8");

      const staleApply = await handleMcpJsonRpcRequest(
        {
          jsonrpc: "2.0",
          id: 13,
          method: "tools/call",
          params: {
            name: "pixel_config_apply",
            arguments: {
              current: staleSnapshot,
              desired: nextDesired,
              dry_run: false,
              confirm: true,
              plan_hash: planHash,
            },
          },
        },
        { defaultConfigPath: stateFile },
      );
      expect((staleApply?.result as { isError?: boolean }).isError).toBe(true);
      expect(JSON.parse(readFileSync(stateFile, "utf8")).resources.pixel.build).toBe("2026.12.17");
    } finally {
      delete process.env.ARCHWAY_TEST_SENSITIVE_SECRET;
    }
  });

  it("rejects missing CLI flag values and live --confirm without --current", async () => {
    const missingFlag = await runPixelCli(["config", "validate", "config.json", "--overlay"]);
    expect(missingFlag.exitCode).toBe(1);
    expect(JSON.parse(missingFlag.stdout).error.code).toBe("MISSING_FLAG_VALUE");

    const dir = makeTmpDir();
    const packDir = join(dir, "pack");
    initPixelAgentPack(packDir);
    const missingCurrent = await runPixelCli([
      "config",
      "apply",
      join(packDir, "config.json"),
      "--confirm",
      "--plan-hash",
      "sha256:0000",
    ]);
    expect(missingCurrent.exitCode).toBe(1);
    expect(JSON.parse(missingCurrent.stdout).error.code).toBe("TARGET_STATE_REQUIRED");
  });
});
