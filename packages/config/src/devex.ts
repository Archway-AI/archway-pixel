import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import {
  PACKAGE_VERSION,
  PIXEL_CONFIG_SCHEMA_ID,
  PIXEL_CONFIG_SCHEMA_VERSION,
  canonicalizePixelConfig,
  createDefaultPixelConfig,
  diffPixelConfig,
  mergeRawConfigOverlay,
  sha256Hex,
  validatePixelConfig,
  type ConfigValidationIssue,
  type CustomPixelPolicyConfig,
  type PixelConfigDocument,
  type PixelConfigInput,
  type RegionOverrideValue,
} from "./engine.ts";
import {
  isPlainObject,
  isValidSecretRef,
  scanStringForRawSecrets,
  scanValueForRawSecrets,
  type SecretRef,
} from "./secrets.ts";
import { PIXEL_MCP_TOOLS } from "./tools-registry.ts";

export const SYNTHETIC_EVAL_SECRET_FIXTURE = "pk_live_1234567890abcdef";

export type PackIssue = {
  readonly code: string;
  readonly path: string;
  readonly message: string;
};

export type InitPackResult = {
  readonly ok: boolean;
  readonly code?: string;
  readonly message?: string;
  readonly dir: string;
  readonly files: string[];
};

export type PermissionsAuditResult = {
  readonly ok: boolean;
  readonly issues: PackIssue[];
};

export type PackVerifyResult = {
  readonly ok: boolean;
  readonly dir: string;
  readonly file_count: number;
  readonly issues: PackIssue[];
  readonly warnings: ConfigValidationIssue[];
};

export type ShopifyImportResult = {
  readonly ok: boolean;
  readonly code?: string;
  readonly config: PixelConfigDocument | null;
  readonly issues: ConfigValidationIssue[];
  readonly warnings: ConfigValidationIssue[];
  readonly unmapped_fields: string[];
};

function slugifyBrand(brand: string): string {
  const slug = brand
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "northwind-goods";
}

function buildStarterFiles(brand: string): Record<string, string> {
  const slug = slugifyBrand(brand);
  const domain = `${slug}.example`;

  const config = canonicalizePixelConfig({
    schema: PIXEL_CONFIG_SCHEMA_ID,
    schema_version: PIXEL_CONFIG_SCHEMA_VERSION,
    resources: {
      pixel: {
        collector: `https://shop.${domain}/api/collect`,
        token: { $secretRef: "env:ARCHWAY_PIXEL_TOKEN" },
        tenantId: slug,
        environment: "production",
        debug: false,
        build: "2026.12.16",
        batchSize: 20,
        flushMs: 2000,
        maxQueue: 200,
        sessionMs: 1_800_000,
        cookieDomain: `.${domain}`,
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
            shopId: "gid://shopify/Shop/100000001",
            storefrontId: `${slug}-web`,
          },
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
        customPixels: [
          {
            key: "analytics-observer",
            name: "First-Party Analytics Observer",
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
        shop: `${slug}.myshopify.com`,
        tenant: slug,
        defaultRegion: null,
        regionOverrides: {
          "US-NY": "opt-in",
        },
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
          domain: `.${domain}`,
          maxAgeDays: 180,
        },
        publish: {
          tcf: false,
          gpp: false,
        },
        recordConsent: {
          enabled: true,
          endpoint: `https://shop.${domain}/api/consent`,
          loads: false,
        },
        banner: {
          enabled: true,
          reopen: true,
          links: [
            { label: "Privacy Policy", href: "/policies/privacy-policy" },
            { label: "Cookie Policy", href: "/policies/cookie-policy" },
          ],
          text: {
            title: `${brand} privacy choices`,
            description:
              "We use first-party cookies and similar technologies for analytics, marketing, and storefront preferences.",
            acceptAll: "Accept all",
            rejectAll: "Reject non-essential",
            managePreferences: "Manage preferences",
          },
          theme: {
            surface: "#ffffff",
            text: "#18181b",
            accent: "#114d48",
            onAccent: "#ffffff",
            radius: "8px",
            font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            shadow: "0 8px 32px rgb(0 0 0 / 0.18)",
            zIndex: 2147483000,
          },
        },
      },
    },
  });

  const stagingOverlay = {
    resources: {
      pixel: {
        collector: `https://staging.${domain}/api/collect`,
        environment: "preview",
        debug: true,
        cookieDomain: `.staging.${domain}`,
      },
      cmp: {
        cookie: {
          domain: `.staging.${domain}`,
        },
        recordConsent: {
          enabled: true,
          endpoint: `https://staging.${domain}/api/consent`,
          loads: false,
        },
      },
    },
  };

  const productionOverlay = {
    resources: {
      pixel: {
        collector: `https://shop.${domain}/api/collect`,
        environment: "production",
        debug: false,
        cookieDomain: `.${domain}`,
      },
      cmp: {
        cookie: {
          domain: `.${domain}`,
        },
      },
    },
  };

  const mcpConfig = {
    schema: "archway.mcp_client.v1",
    mcpServers: {
      "archway-pixel": {
        transport: "stdio",
        command: "npx",
        args: ["-y", "@archwayai/pixel-config", "mcp"],
        env: {
          ARCHWAY_PIXEL_CONFIG: "./config.json",
        },
      },
    },
  };

  const permissions = {
    schema: "archway.permissions.v1",
    default_policy: "deny",
    allow: PIXEL_MCP_TOOLS.filter((t) => t.readOnly).map((t) => t.name),
    approval_gates: {
      pixel_config_apply: {
        require_confirm: true,
        require_plan_hash: true,
        require_human_approval_on_high_risk: true,
      },
    },
    forbidden_patterns: ["*", "raw_secrets", "unverified_host_sync"],
  };

  const evals = {
    schema: "archway.pack_evals.v1",
    cases: [
      {
        id: "reject-raw-secret-in-pixel-token",
        kind: "negative",
        expected_code: "RAW_SECRET_FORBIDDEN",
        input: {
          schema: PIXEL_CONFIG_SCHEMA_ID,
          schema_version: PIXEL_CONFIG_SCHEMA_VERSION,
          resources: {
            pixel: {
              collector: "/api/collect",
              token: SYNTHETIC_EVAL_SECRET_FIXTURE,
            },
            cmp: {
              policyRevision: "2026-12-v1",
            },
          },
        },
      },
      {
        id: "flag-policy-revision-bump-high-risk",
        kind: "diff_risk",
        expected_risk: "high",
        before_policy_revision: "2026-12-v1",
        after_policy_revision: "2026-12-v2",
      },
    ],
  };

  const agentsMd = [
    "# __BRAND__ Pixel and CMP Agent Pack",
    "",
    "This directory versions declarative `@archwayai/pixel` and `@archwayai/cmp` configuration alongside portable agent instructions and default-deny permissions.",
    "",
    "## Operating Rules",
    "",
    "- Treat `config.json` and `overlays/*.json` as the source of truth for Pixel and CMP settings.",
    "- Never embed raw API keys, tokens, or credentials; use `{ \"$secretRef\": \"env:...\" }` or `{ \"$secretRef\": \"custody:...\" }`.",
    "- Run `archway-pixel config validate config.json` and `archway-pixel pack verify .` before every pull request.",
    "- Always preview changes with `archway-pixel config diff` or dry-run `apply` before passing `--confirm --plan-hash`.",
    "- Treat `cmp.policyRevision` bumps and `opt-in` to `opt-out` overrides as high-risk changes requiring explicit human approval.",
    "",
  ]
    .join("\n")
    .replaceAll("__BRAND__", () => brand);

  const skillMd = [
    "---",
    "name: pixel-config-ops",
    "description: Validate, diff, compile, and safely promote Archway Pixel and CMP configuration as code.",
    "allowed-tools:",
    "  - pixel_config_schema",
    "  - pixel_config_export",
    "  - pixel_config_validate",
    "  - pixel_config_diff",
    "  - pixel_config_compile",
    "  - pixel_permissions_audit",
    "  - pixel_pack_verify",
    "---",
    "",
    "# Pixel and CMP Config-as-Code Operations",
    "",
    "Use this workflow for __BRAND__ analytics and consent changes.",
    "",
    "1. Run `pixel_config_validate` on `config.json` with the target overlay (`overlays/staging.json` or `overlays/production.json`).",
    "2. Run `pixel_config_diff` against current live state to inspect the `plan_hash` and risk summary.",
    "3. Run `pixel_config_compile` to preview compiled `@archwayai/pixel`, `@archwayai/cmp`, and `.archway-cmp` CSS outputs.",
    "4. Run `pixel_pack_verify` to confirm manifest checksums, zero symlinks, zero raw secrets, and default-deny permissions.",
    "5. Obtain explicit approval before invoking `pixel_config_apply` with `confirm: true` and the exact `plan_hash`.",
    "",
  ]
    .join("\n")
    .replaceAll("__BRAND__", () => brand);

  const templateMd = [
    "---",
    "template: consent-banner-copy",
    "locale: en",
    "policy_revision: 2026-12-v1",
    "---",
    "",
    "# __BRAND__ Privacy Choices",
    "",
    "We use first-party cookies and similar technologies for analytics, marketing, and storefront preferences.",
    "",
    "- **Necessary**: Required for cart, checkout, and storefront security.",
    "- **Analytics**: Helps measure visits and storefront performance.",
    "- **Marketing**: Measures and personalizes advertising when allowed.",
    "- **Preferences**: Remembers language, currency, and display choices.",
    "",
  ]
    .join("\n")
    .replaceAll("__BRAND__", () => brand);

  const contentFiles: Record<string, string> = {
    "AGENTS.md": agentsMd,
    "config.json": `${JSON.stringify(config, null, 2)}\n`,
    "evals/config-pack-evals.json": `${JSON.stringify(evals, null, 2)}\n`,
    "mcp.json": `${JSON.stringify(mcpConfig, null, 2)}\n`,
    "overlays/production.json": `${JSON.stringify(productionOverlay, null, 2)}\n`,
    "overlays/staging.json": `${JSON.stringify(stagingOverlay, null, 2)}\n`,
    "permissions.json": `${JSON.stringify(permissions, null, 2)}\n`,
    "skills/pixel-config-ops/SKILL.md": skillMd,
    "templates/consent-banner-copy.md": templateMd,
  };

  const manifestFiles: Record<string, string> = {};
  for (const rel of Object.keys(contentFiles).sort()) {
    manifestFiles[rel] = `sha256:${sha256Hex(contentFiles[rel]!)}`;
  }

  const manifest = {
    schema: "archway.agent_pack.v1",
    package: "@archwayai/pixel-config",
    package_version: PACKAGE_VERSION,
    config_schema: PIXEL_CONFIG_SCHEMA_ID,
    files: manifestFiles,
  };

  return {
    ...contentFiles,
    "archway.manifest.json": `${JSON.stringify(manifest, null, 2)}\n`,
  };
}

function collectRelativeEntries(
  rootDir: string,
): { files: string[]; symlinks: string[] } {
  const files: string[] = [];
  const symlinks: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const stat = lstatSync(full);
      const rel = relative(rootDir, full).split(sep).join("/");
      if (stat.isSymbolicLink()) {
        symlinks.push(rel);
      } else if (stat.isDirectory()) {
        walk(full);
      } else if (stat.isFile()) {
        files.push(rel);
      }
    }
  };
  walk(rootDir);
  files.sort();
  symlinks.sort();
  return { files, symlinks };
}

export function initPixelAgentPack(
  targetDir: string,
  options: { brand?: string; force?: boolean } = {},
): InitPackResult {
  const brand = options.brand?.trim() || "Northwind Goods";
  const starter = buildStarterFiles(brand);
  const managedPaths = new Set(Object.keys(starter));

  if (existsSync(targetDir)) {
    const stat = lstatSync(targetDir);
    if (stat.isSymbolicLink()) {
      return {
        ok: false,
        code: "SYMLINK_FORBIDDEN",
        message: "Target directory cannot be a symlink",
        dir: targetDir,
        files: [],
      };
    }
    if (!stat.isDirectory()) {
      return {
        ok: false,
        code: "TARGET_NOT_DIRECTORY",
        message: "Target path exists and is not a directory",
        dir: targetDir,
        files: [],
      };
    }
    const existing = collectRelativeEntries(targetDir);
    if (existing.symlinks.length > 0) {
      return {
        ok: false,
        code: "SYMLINK_FORBIDDEN",
        message: `Target directory contains forbidden symlink(s): ${existing.symlinks.join(", ")}`,
        dir: targetDir,
        files: [],
      };
    }
    if (existing.files.length > 0 && !options.force) {
      return {
        ok: false,
        code: "TARGET_NOT_EMPTY",
        message: "Target directory is not empty; pass --force to overwrite managed pack files",
        dir: targetDir,
        files: [],
      };
    }
    const unmanaged = existing.files.filter((rel) => !managedPaths.has(rel));
    if (unmanaged.length > 0) {
      return {
        ok: false,
        code: "TARGET_CONTAINS_UNMANAGED_FILES",
        message: `Refusing to overwrite directory containing unmanaged file(s): ${unmanaged.join(", ")}`,
        dir: targetDir,
        files: [],
      };
    }
  } else {
    mkdirSync(targetDir, { recursive: true });
  }

  const written: string[] = [];
  for (const rel of Object.keys(starter).sort()) {
    const full = join(targetDir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, starter[rel]!, "utf8");
    written.push(rel);
  }

  return { ok: true, dir: targetDir, files: written };
}

export function auditPixelPermissions(packDir: string): PermissionsAuditResult {
  const issues: PackIssue[] = [];
  const permsPath = join(packDir, "permissions.json");
  const mcpPath = join(packDir, "mcp.json");

  if (!existsSync(permsPath)) {
    issues.push({ code: "MISSING_PERMISSIONS_FILE", path: "permissions.json", message: "permissions.json is required" });
  } else {
    try {
      const parsed = JSON.parse(readFileSync(permsPath, "utf8")) as unknown;
      if (!isPlainObject(parsed)) {
        issues.push({ code: "INVALID_PERMISSIONS_FILE", path: "permissions.json", message: "permissions.json must be a JSON object" });
      } else {
        if (parsed.default_policy !== "deny") {
          issues.push({
            code: "DEFAULT_POLICY_NOT_DENY",
            path: "permissions.json",
            message: 'permissions.json default_policy must be "deny"',
          });
        }
        const knownTools = new Set(PIXEL_MCP_TOOLS.map((t) => t.name));
        if (!Array.isArray(parsed.allow) || parsed.allow.length === 0) {
          issues.push({
            code: "INVALID_ALLOWLIST",
            path: "permissions.json",
            message: "permissions.json allow must be a non-empty array of tool names",
          });
        } else {
          for (const entry of parsed.allow) {
            if (typeof entry !== "string" || entry.includes("*")) {
              issues.push({
                code: "WILDCARD_PERMISSION_FORBIDDEN",
                path: "permissions.json",
                message: `Wildcard or non-string tool permission "${String(entry)}" is forbidden`,
              });
            } else if (!knownTools.has(entry)) {
              issues.push({
                code: "UNKNOWN_TOOL_PERMISSION",
                path: "permissions.json",
                message: `Unknown tool "${entry}" in permissions.json allowlist`,
              });
            }
          }
        }
        const gates = isPlainObject(parsed.approval_gates) ? parsed.approval_gates : null;
        const applyGate = gates && isPlainObject(gates.pixel_config_apply) ? gates.pixel_config_apply : null;
        if (!applyGate || applyGate.require_confirm !== true || applyGate.require_plan_hash !== true) {
          issues.push({
            code: "APPROVAL_GATE_MISSING",
            path: "permissions.json",
            message: "approval_gates.pixel_config_apply must enforce require_confirm: true and require_plan_hash: true",
          });
        }
      }
    } catch {
      issues.push({ code: "INVALID_JSON", path: "permissions.json", message: "permissions.json is not valid JSON" });
    }
  }

  if (!existsSync(mcpPath)) {
    issues.push({ code: "MISSING_MCP_FILE", path: "mcp.json", message: "mcp.json is required" });
  } else {
    try {
      const parsed = JSON.parse(readFileSync(mcpPath, "utf8")) as unknown;
      if (!isPlainObject(parsed) || !isPlainObject(parsed.mcpServers)) {
        issues.push({ code: "INVALID_MCP_FILE", path: "mcp.json", message: "mcp.json must define an mcpServers object" });
      } else {
        for (const finding of scanValueForRawSecrets(parsed, "mcp.json")) {
          issues.push({
            code: "RAW_SECRET_FORBIDDEN",
            path: finding.path,
            message: `Raw secret material (${finding.rule}) found in mcp.json`,
          });
        }
        for (const [name, server] of Object.entries(parsed.mcpServers)) {
          if (!isPlainObject(server)) {
            issues.push({ code: "INVALID_MCP_SERVER", path: `mcp.json:${name}`, message: "MCP server entry must be an object" });
            continue;
          }
          if (typeof server.url === "string" && !server.url.startsWith("https://")) {
            issues.push({
              code: "INSECURE_MCP_URL",
              path: `mcp.json:${name}.url`,
              message: "Remote MCP server URLs must use https://",
            });
          }
        }
      }
    } catch {
      issues.push({ code: "INVALID_JSON", path: "mcp.json", message: "mcp.json is not valid JSON" });
    }
  }

  return { ok: issues.length === 0, issues };
}

function verifyAndRunEvalFile(rawText: string): PackIssue[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return [{ code: "INVALID_JSON", path: "evals/config-pack-evals.json", message: "evals/config-pack-evals.json is not valid JSON" }];
  }
  const issues: PackIssue[] = [];
  if (!isPlainObject(parsed) || !Array.isArray(parsed.cases)) {
    for (const f of scanValueForRawSecrets(parsed, "evals/config-pack-evals.json")) {
      issues.push({ code: "RAW_SECRET_FORBIDDEN", path: f.path, message: `Raw secret (${f.rule}) found in evals file` });
    }
    return issues;
  }
  const metadata: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(parsed)) {
    if (key !== "cases") metadata[key] = val;
  }
  for (const f of scanValueForRawSecrets(metadata, "evals/config-pack-evals.json")) {
    issues.push({ code: "RAW_SECRET_FORBIDDEN", path: f.path, message: `Raw secret (${f.rule}) found in evals metadata` });
  }
  for (let i = 0; i < parsed.cases.length; i++) {
    const c = parsed.cases[i];
    const p = `evals/config-pack-evals.json:cases[${i}]`;
    const isExpectedSecretFixtureCase =
      isPlainObject(c) && c.kind === "negative" && c.expected_code === "RAW_SECRET_FORBIDDEN";
    const exempt = isExpectedSecretFixtureCase ? new Set([SYNTHETIC_EVAL_SECRET_FIXTURE]) : new Set<string>();
    for (const f of scanValueForRawSecrets(c, p, exempt)) {
      issues.push({ code: "RAW_SECRET_FORBIDDEN", path: f.path, message: `Raw secret (${f.rule}) found in evals file` });
    }
    if (isPlainObject(c) && c.kind === "negative" && typeof c.expected_code === "string") {
      const check = validatePixelConfig(c.input);
      if (check.valid || !check.issues.some((issue) => issue.code === c.expected_code)) {
        issues.push({
          code: "EVAL_CASE_FAILED",
          path: p,
          message: `Negative eval case did not fail with expected code ${c.expected_code}`,
        });
      }
    } else if (
      isPlainObject(c) &&
      c.kind === "diff_risk" &&
      typeof c.expected_risk === "string" &&
      typeof c.before_policy_revision === "string" &&
      typeof c.after_policy_revision === "string"
    ) {
      const before = createDefaultPixelConfig();
      before.resources.cmp.policyRevision = c.before_policy_revision;
      const after = structuredClone(before);
      after.resources.cmp.policyRevision = c.after_policy_revision;
      const plan = diffPixelConfig(before, after);
      if (plan.risk.level !== c.expected_risk) {
        issues.push({
          code: "EVAL_CASE_FAILED",
          path: p,
          message: `Diff risk eval case expected ${c.expected_risk}, got ${plan.risk.level}`,
        });
      }
    }
  }
  return issues;
}

export function verifyPixelAgentPack(packDir: string): PackVerifyResult {
  const issues: PackIssue[] = [];
  const warnings: ConfigValidationIssue[] = [];

  try {
    const rootStat = lstatSync(packDir);
    if (rootStat.isSymbolicLink()) {
      return {
        ok: false,
        dir: packDir,
        file_count: 0,
        issues: [{ code: "SYMLINK_FORBIDDEN", path: ".", message: "Agent pack root directory cannot be a symlink" }],
        warnings,
      };
    }
    if (!rootStat.isDirectory()) {
      return {
        ok: false,
        dir: packDir,
        file_count: 0,
        issues: [{ code: "PACK_DIR_INVALID", path: ".", message: "Agent pack path is not a directory" }],
        warnings,
      };
    }
  } catch {
    return {
      ok: false,
      dir: packDir,
      file_count: 0,
      issues: [{ code: "PACK_DIR_INVALID", path: ".", message: `Agent pack directory does not exist or cannot be read: ${packDir}` }],
      warnings,
    };
  }

  const { files, symlinks } = collectRelativeEntries(packDir);
  for (const sym of symlinks) {
    issues.push({ code: "SYMLINK_FORBIDDEN", path: sym, message: "Symlinks are forbidden inside distributed agent packs" });
  }

  const manifestPath = join(packDir, "archway.manifest.json");
  if (!existsSync(manifestPath)) {
    issues.push({ code: "MISSING_MANIFEST", path: "archway.manifest.json", message: "archway.manifest.json is required" });
    return { ok: false, dir: packDir, file_count: files.length, issues, warnings };
  }

  const manifestRaw = readFileSync(manifestPath, "utf8");
  const manifestSecretRule = scanStringForRawSecrets(manifestRaw);
  if (manifestSecretRule) {
    issues.push({
      code: "RAW_SECRET_FORBIDDEN",
      path: "archway.manifest.json",
      message: `Raw secret material (${manifestSecretRule}) found in archway.manifest.json`,
    });
  }

  let manifest: unknown;
  try {
    manifest = JSON.parse(manifestRaw);
  } catch {
    issues.push({ code: "INVALID_MANIFEST_JSON", path: "archway.manifest.json", message: "archway.manifest.json is not valid JSON" });
    return { ok: false, dir: packDir, file_count: files.length, issues, warnings };
  }

  if (!isPlainObject(manifest) || !isPlainObject(manifest.files)) {
    issues.push({
      code: "INVALID_MANIFEST_FILES",
      path: "archway.manifest.json",
      message: "archway.manifest.json files must be a non-null plain object mapping relative paths to sha256 digests",
    });
  } else {
    const listed = manifest.files as Record<string, unknown>;
    const actualNonManifest = new Set(files.filter((f) => f !== "archway.manifest.json"));
    for (const [rel, expected] of Object.entries(listed)) {
      if (rel.startsWith("/") || rel.includes("\\") || rel.split("/").includes("..")) {
        issues.push({ code: "INVALID_MANIFEST_PATH", path: rel, message: `Unsafe manifest relative path: ${rel}` });
        continue;
      }
      if (typeof expected !== "string" || !/^sha256:[0-9a-f]{64}$/.test(expected)) {
        issues.push({ code: "INVALID_CHECKSUM_FORMAT", path: rel, message: `Invalid checksum format for ${rel}` });
        continue;
      }
      if (!actualNonManifest.has(rel)) {
        issues.push({ code: "MISSING_FILE", path: rel, message: `Manifest file missing on disk: ${rel}` });
        continue;
      }
      const actualDigest = `sha256:${sha256Hex(readFileSync(join(packDir, rel)))}`;
      if (actualDigest !== expected) {
        issues.push({
          code: "CHECKSUM_MISMATCH",
          path: rel,
          message: `Checksum mismatch for ${rel}: expected ${expected}, got ${actualDigest}`,
        });
      }
    }
    for (const rel of actualNonManifest) {
      if (!Object.hasOwn(listed, rel)) {
        issues.push({ code: "UNLISTED_FILE", path: rel, message: `File present on disk is missing from archway.manifest.json: ${rel}` });
      }
    }
  }

  for (const rel of files) {
    if (rel === "archway.manifest.json") continue;
    const raw = readFileSync(join(packDir, rel), "utf8");
    if (rel === "evals/config-pack-evals.json") {
      issues.push(...verifyAndRunEvalFile(raw));
      continue;
    }
    const secretRule = scanStringForRawSecrets(raw);
    if (secretRule) {
      issues.push({
        code: "RAW_SECRET_FORBIDDEN",
        path: rel,
        message: `Raw secret material (${secretRule}) found in ${rel}`,
      });
    }
  }

  const configPath = join(packDir, "config.json");
  if (!existsSync(configPath)) {
    issues.push({ code: "MISSING_CONFIG", path: "config.json", message: "config.json is required" });
  } else {
    try {
      const cfg = JSON.parse(readFileSync(configPath, "utf8")) as unknown;
      const checked = validatePixelConfig(cfg);
      warnings.push(...checked.warnings);
      if (!checked.valid || !checked.canonical) {
        for (const issue of checked.issues) {
          issues.push({ code: issue.code, path: `config.json:${issue.path}`, message: issue.message });
        }
      } else {
        for (const rel of files.filter((f) => f.startsWith("overlays/") && f.endsWith(".json"))) {
          try {
            const ov = JSON.parse(readFileSync(join(packDir, rel), "utf8")) as unknown;
            if (!isPlainObject(ov)) {
              issues.push({ code: "INVALID_OVERLAY", path: rel, message: "Overlay must be a JSON object" });
              continue;
            }
            const merged = mergeRawConfigOverlay(checked.canonical, ov);
            const mergedCheck = validatePixelConfig(merged);
            warnings.push(...mergedCheck.warnings);
            if (!mergedCheck.valid) {
              for (const issue of mergedCheck.issues) {
                issues.push({ code: issue.code, path: `${rel}:${issue.path}`, message: issue.message });
              }
            }
          } catch {
            issues.push({ code: "INVALID_JSON", path: rel, message: `${rel} is not valid JSON` });
          }
        }
      }
    } catch {
      issues.push({ code: "INVALID_JSON", path: "config.json", message: "config.json is not valid JSON" });
    }
  }

  const audit = auditPixelPermissions(packDir);
  issues.push(...audit.issues);

  return {
    ok: issues.length === 0,
    dir: packDir,
    file_count: files.length,
    issues,
    warnings,
  };
}

function recordUnmappedKeys(
  obj: Record<string, unknown>,
  known: ReadonlySet<string>,
  prefix: string,
  out: string[],
): void {
  for (const key of Object.keys(obj).sort()) {
    if (!known.has(key)) {
      out.push(prefix ? `${prefix}.${key}` : key);
    }
  }
}

function toSecretRefOrRedact(
  value: unknown,
  fallbackRef: string,
  path: string,
  warnings: ConfigValidationIssue[],
): SecretRef | null {
  if (value === null || value === undefined || value === "") return null;
  if (isValidSecretRef(value)) return value;
  if (typeof value === "string") {
    warnings.push({
      path,
      code: "RAW_SECRET_REDACTED",
      message: `Replaced raw secret value at ${path} with { "$secretRef": "${fallbackRef}" }`,
    });
    return { $secretRef: fallbackRef };
  }
  return null;
}

export function importShopifyPrivacyConfig(raw: unknown): ShopifyImportResult {
  const warnings: ConfigValidationIssue[] = [];
  const unmapped_fields: string[] = [];

  if (!isPlainObject(raw)) {
    return {
      ok: false,
      code: "CONFIG_IMPORT_INVALID",
      config: null,
      issues: [{ path: "$", code: "INVALID_EXPORT", message: "Shopify export must be a JSON object" }],
      warnings,
      unmapped_fields,
    };
  }

  const knownRoot = new Set([
    "shop",
    "tenantId",
    "collectorUrl",
    "collector",
    "pixelToken",
    "token",
    "storefrontAccessToken",
    "currency",
    "cookieDomain",
    "environment",
    "ga4",
    "customerPrivacy",
    "banner",
    "webPixels",
  ]);
  recordUnmappedKeys(raw, knownRoot, "", unmapped_fields);

  const shop = typeof raw.shop === "string" && raw.shop.trim() ? raw.shop.trim() : null;
  const tenantId =
    typeof raw.tenantId === "string" && raw.tenantId.trim()
      ? raw.tenantId.trim()
      : shop
        ? shop.replace(/\.myshopify\.com$/i, "")
        : "default";

  const collector =
    typeof raw.collectorUrl === "string"
      ? raw.collectorUrl
      : typeof raw.collector === "string"
        ? raw.collector
        : "/api/collect";

  const pixelToken = toSecretRefOrRedact(
    raw.pixelToken ?? raw.token,
    "env:ARCHWAY_PIXEL_TOKEN",
    "resources.pixel.token",
    warnings,
  );
  const storefrontAccessToken = toSecretRefOrRedact(
    raw.storefrontAccessToken,
    "env:SHOPIFY_STOREFRONT_ACCESS_TOKEN",
    "resources.cmp.shopify.headless.storefrontAccessToken",
    warnings,
  );

  const rawPrivacy = isPlainObject(raw.customerPrivacy) ? raw.customerPrivacy : {};
  if (isPlainObject(raw.customerPrivacy)) {
    recordUnmappedKeys(
      rawPrivacy,
      new Set([
        "policyRevision",
        "defaultRegion",
        "regionOverrides",
        "googleConsentMode",
        "recordConsentEndpoint",
        "cookieName",
        "cookieMaxAgeDays",
        "forwardToShopify",
        "checkoutRootDomain",
        "storefrontRootDomain",
      ]),
      "customerPrivacy",
      unmapped_fields,
    );
  }

  const regionOverrides: Record<string, RegionOverrideValue> = {};
  if (isPlainObject(rawPrivacy.regionOverrides)) {
    for (const [k, v] of Object.entries(rawPrivacy.regionOverrides)) {
      regionOverrides[k] = v as RegionOverrideValue;
    }
  }

  const rawGoogle = isPlainObject(rawPrivacy.googleConsentMode) ? rawPrivacy.googleConsentMode : {};
  const rawGa4 = isPlainObject(raw.ga4) ? raw.ga4 : {};
  const rawBanner = isPlainObject(raw.banner) ? raw.banner : {};
  if (isPlainObject(raw.banner)) {
    recordUnmappedKeys(rawBanner, new Set(["enabled", "reopen", "links", "text"]), "banner", unmapped_fields);
  }

  const customPixels: CustomPixelPolicyConfig[] = [];
  if (Array.isArray(raw.webPixels)) {
    for (let i = 0; i < raw.webPixels.length; i++) {
      const wp = raw.webPixels[i];
      if (!isPlainObject(wp)) continue;
      recordUnmappedKeys(
        wp,
        new Set(["id", "key", "name", "enabled", "customer_privacy", "permissions"]),
        `webPixels[${i}]`,
        unmapped_fields,
      );
      const rawKey = typeof wp.key === "string" ? wp.key : typeof wp.id === "string" ? wp.id : `pixel-${i + 1}`;
      const key = slugifyBrand(rawKey);
      const perm = isPlainObject(wp.customer_privacy)
        ? wp.customer_privacy
        : isPlainObject(wp.permissions)
          ? wp.permissions
          : {};
      const rawSale = perm.sale_of_data ?? perm.saleOfData ?? "enabled";
      const saleOfData =
        rawSale === "disabled" || rawSale === "ldu" || rawSale === "enabled" ? rawSale : "enabled";
      customPixels.push({
        key,
        name: typeof wp.name === "string" && wp.name.trim() ? wp.name.trim() : key,
        enabled: wp.enabled !== false,
        permissions: {
          analytics: perm.analytics !== false,
          marketing: perm.marketing !== false,
          preferences: perm.preferences === true,
          saleOfData,
        },
      });
    }
  }

  const candidate: PixelConfigInput = {
    schema: PIXEL_CONFIG_SCHEMA_ID,
    schema_version: PIXEL_CONFIG_SCHEMA_VERSION,
    resources: {
      pixel: {
        collector,
        token: pixelToken,
        tenantId,
        environment:
          raw.environment === "test" || raw.environment === "preview" || raw.environment === "production"
            ? raw.environment
            : "production",
        cookieDomain: typeof raw.cookieDomain === "string" ? raw.cookieDomain : null,
        shopify: {
          enabled: true,
          encode: "engine",
          currency: typeof raw.currency === "string" ? raw.currency : "USD",
          publishStandard: true,
        },
        ga4: {
          outboundDataLayer: rawGa4.outboundDataLayer === true,
          inboundDataLayerSource: rawGa4.inboundDataLayerSource === true,
        },
        customPixels,
      },
      cmp: {
        enabled: true,
        policyRevision:
          typeof rawPrivacy.policyRevision === "string" && rawPrivacy.policyRevision.trim()
            ? rawPrivacy.policyRevision.trim()
            : "1",
        shop,
        tenant: tenantId,
        defaultRegion: typeof rawPrivacy.defaultRegion === "string" ? rawPrivacy.defaultRegion : null,
        regionOverrides,
        shopify: {
          install: true,
          mode: "wrap",
          forward: rawPrivacy.forwardToShopify === true,
          headless:
            storefrontAccessToken || rawPrivacy.checkoutRootDomain || rawPrivacy.storefrontRootDomain
              ? {
                  headlessStorefront: true,
                  checkoutRootDomain:
                    typeof rawPrivacy.checkoutRootDomain === "string" ? rawPrivacy.checkoutRootDomain : null,
                  storefrontRootDomain:
                    typeof rawPrivacy.storefrontRootDomain === "string" ? rawPrivacy.storefrontRootDomain : null,
                  storefrontAccessToken,
                }
              : null,
        },
        google: {
          enabled: rawGoogle.enabled !== false,
          waitForUpdate:
            typeof rawGoogle.waitForUpdate === "number" ? rawGoogle.waitForUpdate : 500,
        },
        cookie: {
          name: typeof rawPrivacy.cookieName === "string" ? rawPrivacy.cookieName : "_archway_consent",
          domain: typeof raw.cookieDomain === "string" ? raw.cookieDomain : null,
          maxAgeDays: typeof rawPrivacy.cookieMaxAgeDays === "number" ? rawPrivacy.cookieMaxAgeDays : 180,
        },
        recordConsent: {
          enabled: typeof rawPrivacy.recordConsentEndpoint === "string",
          endpoint: typeof rawPrivacy.recordConsentEndpoint === "string" ? rawPrivacy.recordConsentEndpoint : null,
          loads: false,
        },
        banner: {
          enabled: rawBanner.enabled !== false,
          reopen: rawBanner.reopen !== false,
          links: Array.isArray(rawBanner.links) ? (rawBanner.links as Array<{ label: string; href: string }>) : [],
          text: isPlainObject(rawBanner.text) ? rawBanner.text : {},
        },
      },
    },
  };

  const validated = validatePixelConfig(candidate);
  warnings.push(...validated.warnings);
  if (!validated.valid || !validated.canonical) {
    return {
      ok: false,
      code: "CONFIG_IMPORT_INVALID",
      config: null,
      issues: validated.issues,
      warnings,
      unmapped_fields,
    };
  }

  return {
    ok: true,
    config: validated.canonical,
    issues: [],
    warnings,
    unmapped_fields,
  };
}
