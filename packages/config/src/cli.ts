import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  ConfigApplyError,
  PACKAGE_VERSION,
  applyPixelConfig,
  canonicalizePixelConfig,
  compileRuntimeConfigs,
  createDefaultPixelConfig,
  diffPixelConfig,
  getPixelConfigJsonSchema,
  mergeRawConfigOverlay,
  revisionForDocument,
  validatePixelConfig,
  type PixelConfigInput,
} from "./engine.ts";
import {
  auditPixelPermissions,
  importShopifyPrivacyConfig,
  initPixelAgentPack,
  verifyPixelAgentPack,
} from "./devex.ts";
import { createFileConfigStore } from "./http.ts";
import { runStdioMcpServer } from "./mcp.ts";
import { isPlainObject } from "./secrets.ts";

export type CliResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

type ParsedArgs = {
  positionals: string[];
  flags: Record<string, string | boolean>;
  error?: string;
};

const VALUE_FLAGS = new Set([
  "file",
  "current",
  "overlay",
  "plan-hash",
  "expected-revision",
  "format",
  "brand",
  "out",
]);

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (token === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        if (VALUE_FLAGS.has(key)) {
          const next = argv[i + 1];
          if (next === undefined || next.startsWith("--")) {
            return { positionals, flags, error: `Flag --${key} requires a value` };
          }
          flags[key] = argv[++i]!;
        } else {
          flags[key] = true;
        }
      }
    } else if (token === "-v") {
      flags.version = true;
    } else if (token === "-h") {
      flags.help = true;
    } else {
      positionals.push(token);
    }
  }
  return { positionals, flags };
}

function stringFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const val = flags[key];
  return typeof val === "string" ? val : undefined;
}

function jsonOut(exitCode: number, body: unknown): CliResult {
  return { exitCode, stdout: `${JSON.stringify(body, null, 2)}\n`, stderr: "" };
}

function errOut(code: string, message: string, details?: unknown): CliResult {
  return jsonOut(1, { error: { code, message, ...(details !== undefined ? { details } : {}) } });
}

function readJsonFile(filePath: string): unknown {
  return JSON.parse(readFileSync(filePath, "utf8")) as unknown;
}

function loadDesiredWithOverlay(configPath: string, overlayPath?: string): { ok: true; doc: PixelConfigInput } | { ok: false; res: CliResult } {
  if (!existsSync(configPath)) {
    return { ok: false, res: errOut("FILE_NOT_FOUND", `Config file not found: ${configPath}`) };
  }
  let raw: unknown;
  try {
    raw = readJsonFile(configPath);
  } catch {
    return { ok: false, res: errOut("INVALID_JSON", `Invalid JSON in ${configPath}`) };
  }
  const baseCheck = validatePixelConfig(raw);
  if (!baseCheck.valid || !baseCheck.canonical) {
    return { ok: false, res: errOut("CONFIG_INVALID", "Config validation failed", baseCheck.issues) };
  }
  if (!overlayPath) return { ok: true, doc: baseCheck.canonical };
  if (!existsSync(overlayPath)) {
    return { ok: false, res: errOut("FILE_NOT_FOUND", `Overlay file not found: ${overlayPath}`) };
  }
  let overlayRaw: unknown;
  try {
    overlayRaw = readJsonFile(overlayPath);
  } catch {
    return { ok: false, res: errOut("INVALID_JSON", `Invalid JSON in overlay ${overlayPath}`) };
  }
  if (!isPlainObject(overlayRaw)) {
    return { ok: false, res: errOut("INVALID_OVERLAY", "Overlay file must contain a JSON object") };
  }
  const merged = mergeRawConfigOverlay(baseCheck.canonical, overlayRaw);
  const mergedCheck = validatePixelConfig(merged);
  if (!mergedCheck.valid || !mergedCheck.canonical) {
    return { ok: false, res: errOut("CONFIG_INVALID", "Merged overlay config failed validation", mergedCheck.issues) };
  }
  return { ok: true, doc: mergedCheck.canonical };
}

function usageText(): string {
  return [
    `archway-pixel v${PACKAGE_VERSION}`,
    "",
    "Usage:",
    "  archway-pixel --version",
    "  archway-pixel init <dir> [--brand <name>] [--force]",
    "  archway-pixel pack verify <dir>",
    "  archway-pixel permissions audit <dir>",
    "  archway-pixel config schema",
    "  archway-pixel config export [--file <state.json>]",
    "  archway-pixel config validate <config.json> [--overlay <overlay.json>]",
    "  archway-pixel config diff <desired.json> [--current <state.json>] [--overlay <overlay.json>] [--prune]",
    "  archway-pixel config drift <desired.json> [--current <state.json>] [--overlay <overlay.json>] [--prune]",
    "  archway-pixel config apply <desired.json> [--current <state.json>] [--overlay <overlay.json>] [--confirm --plan-hash <hash>] [--prune]",
    "  archway-pixel config compile <config.json> [--overlay <overlay.json>] [--format json|css]",
    "  archway-pixel config import shopify <export.json> [--out <config.json>]",
    "  archway-pixel mcp",
    "",
  ].join("\n");
}

export async function runPixelCli(argv: string[]): Promise<CliResult> {
  const { positionals, flags, error } = parseArgs(argv);
  if (error) return errOut("MISSING_FLAG_VALUE", error);

  if (flags.version === true) {
    if (flags.json === true) {
      return jsonOut(0, { name: "archway-pixel", version: PACKAGE_VERSION });
    }
    return { exitCode: 0, stdout: `${PACKAGE_VERSION}\n`, stderr: "" };
  }

  if (flags.help === true || positionals.length === 0) {
    return { exitCode: 0, stdout: usageText(), stderr: "" };
  }

  const [cmd, sub, arg1, arg2] = positionals;

  try {
    if (cmd === "mcp") {
      await runStdioMcpServer();
      return { exitCode: 0, stdout: "", stderr: "" };
    }

    if (cmd === "init") {
      const targetDir = sub;
      if (!targetDir) return errOut("INVALID_ARGUMENTS", "Usage: archway-pixel init <dir> [--brand <name>] [--force]");
      const result = initPixelAgentPack(targetDir, {
        brand: stringFlag(flags, "brand"),
        force: flags.force === true,
      });
      return jsonOut(result.ok ? 0 : 1, result);
    }

    if (cmd === "pack" && sub === "verify") {
      if (!arg1) return errOut("INVALID_ARGUMENTS", "Usage: archway-pixel pack verify <dir>");
      const result = verifyPixelAgentPack(arg1);
      return jsonOut(result.ok ? 0 : 1, result);
    }

    if (cmd === "permissions" && sub === "audit") {
      if (!arg1) return errOut("INVALID_ARGUMENTS", "Usage: archway-pixel permissions audit <dir>");
      const result = auditPixelPermissions(arg1);
      return jsonOut(result.ok ? 0 : 1, result);
    }

    if (cmd === "config") {
      if (sub === "schema") {
        return jsonOut(0, getPixelConfigJsonSchema());
      }

      if (sub === "export") {
        const filePath = stringFlag(flags, "file") ?? arg1;
        const doc = filePath && existsSync(filePath)
          ? canonicalizePixelConfig(readJsonFile(filePath) as PixelConfigInput)
          : createDefaultPixelConfig();
        return jsonOut(0, {
          revision: revisionForDocument(doc),
          content_sha256: doc.content_sha256,
          config: doc,
        });
      }

      if (sub === "validate") {
        if (!arg1) return errOut("INVALID_ARGUMENTS", "Usage: archway-pixel config validate <config.json> [--overlay <overlay.json>]");
        if (!existsSync(arg1)) return errOut("FILE_NOT_FOUND", `Config file not found: ${arg1}`);
        let raw: unknown;
        try {
          raw = readJsonFile(arg1);
        } catch {
          return errOut("INVALID_JSON", `Invalid JSON in ${arg1}`);
        }
        const overlayPath = stringFlag(flags, "overlay");
        const base = validatePixelConfig(raw);
        if (!base.valid || !base.canonical) {
          return jsonOut(1, { valid: false, issues: base.issues, warnings: base.warnings, content_sha256: null });
        }
        if (overlayPath) {
          if (!existsSync(overlayPath)) return errOut("FILE_NOT_FOUND", `Overlay file not found: ${overlayPath}`);
          let ov: unknown;
          try {
            ov = readJsonFile(overlayPath);
          } catch {
            return errOut("INVALID_JSON", `Invalid JSON in overlay ${overlayPath}`);
          }
          if (!isPlainObject(ov)) return errOut("INVALID_OVERLAY", "Overlay file must contain a JSON object");
          const merged = mergeRawConfigOverlay(base.canonical, ov);
          const mergedCheck = validatePixelConfig(merged);
          return jsonOut(mergedCheck.valid ? 0 : 1, {
            valid: mergedCheck.valid,
            issues: mergedCheck.issues,
            warnings: mergedCheck.warnings,
            content_sha256: mergedCheck.canonical?.content_sha256 ?? null,
          });
        }
        return jsonOut(0, {
          valid: true,
          issues: [],
          warnings: base.warnings,
          content_sha256: base.canonical.content_sha256,
        });
      }

      if (sub === "diff" || sub === "drift") {
        if (!arg1) return errOut("INVALID_ARGUMENTS", `Usage: archway-pixel config ${sub} <desired.json> [--current <state.json>]`);
        const loaded = loadDesiredWithOverlay(arg1, stringFlag(flags, "overlay"));
        if (!loaded.ok) return loaded.res;
        const currentPath = stringFlag(flags, "current");
        const current =
          currentPath && existsSync(currentPath)
            ? (readJsonFile(currentPath) as PixelConfigInput)
            : createDefaultPixelConfig();
        const plan = diffPixelConfig(current, loaded.doc, { prune: flags.prune === true });
        return jsonOut(plan.has_changes ? 2 : 0, plan);
      }

      if (sub === "apply") {
        if (!arg1) return errOut("INVALID_ARGUMENTS", "Usage: archway-pixel config apply <desired.json> [--current <state.json>] [--confirm --plan-hash <hash>]");
        const loaded = loadDesiredWithOverlay(arg1, stringFlag(flags, "overlay"));
        if (!loaded.ok) return loaded.res;
        const currentPath = stringFlag(flags, "current");
        const confirm = flags.confirm === true;
        const planHash = stringFlag(flags, "plan-hash");
        const expectedRevision = stringFlag(flags, "expected-revision");
        if (confirm && !planHash) {
          return errOut("PLAN_HASH_REQUIRED", "Live apply with --confirm requires --plan-hash from diff/drift");
        }
        if (confirm && !currentPath) {
          return errOut("TARGET_STATE_REQUIRED", "Live apply with --confirm requires --current <state.json>");
        }
        let current: PixelConfigInput = createDefaultPixelConfig();
        if (currentPath && existsSync(currentPath)) {
          try {
            current = readJsonFile(currentPath) as PixelConfigInput;
          } catch {
            return errOut("INVALID_JSON", `Invalid JSON in current state file ${currentPath}`);
          }
        }
        const receipt = applyPixelConfig(current, loaded.doc, {
          dryRun: !confirm,
          expectedPlanHash: planHash,
          expectedRevision,
          prune: flags.prune === true,
        });
        if (confirm && receipt.applied && currentPath) {
          await createFileConfigStore(currentPath).write(receipt.config);
        }
        return jsonOut(0, receipt);
      }

      if (sub === "compile") {
        if (!arg1) return errOut("INVALID_ARGUMENTS", "Usage: archway-pixel config compile <config.json> [--overlay <overlay.json>] [--format json|css]");
        const loaded = loadDesiredWithOverlay(arg1, stringFlag(flags, "overlay"));
        if (!loaded.ok) return loaded.res;
        const compiled = compileRuntimeConfigs(loaded.doc, { allowProcessEnv: false });
        const format = stringFlag(flags, "format") ?? "json";
        if (format === "css") {
          return { exitCode: 0, stdout: compiled.bannerCss, stderr: "" };
        }
        return jsonOut(0, compiled);
      }

      if (sub === "import" && arg1 === "shopify") {
        if (!arg2) return errOut("INVALID_ARGUMENTS", "Usage: archway-pixel config import shopify <export.json> [--out <config.json>]");
        if (!existsSync(arg2)) return errOut("FILE_NOT_FOUND", `Export file not found: ${arg2}`);
        let raw: unknown;
        try {
          raw = readJsonFile(arg2);
        } catch {
          return errOut("INVALID_JSON", `Invalid JSON in ${arg2}`);
        }
        const imported = importShopifyPrivacyConfig(raw);
        if (!imported.ok || !imported.config) {
          return errOut(
            imported.code ?? "CONFIG_IMPORT_INVALID",
            "Imported Shopify configuration failed validation; no output file was written",
            { issues: imported.issues, warnings: imported.warnings, unmapped_fields: imported.unmapped_fields },
          );
        }
        const outPath = stringFlag(flags, "out");
        if (outPath) {
          mkdirSync(dirname(outPath), { recursive: true });
          writeFileSync(outPath, `${JSON.stringify(imported.config, null, 2)}\n`, "utf8");
        }
        return jsonOut(0, {
          ok: true,
          ...(outPath ? { written_to: outPath } : {}),
          warnings: imported.warnings,
          unmapped_fields: imported.unmapped_fields,
          config: imported.config,
        });
      }
    }

    return errOut("UNKNOWN_COMMAND", `Unknown command: ${argv.join(" ")}`);
  } catch (err) {
    if (err instanceof ConfigApplyError) {
      return errOut(err.code, err.message);
    }
    return errOut("CLI_ERROR", err instanceof Error ? err.message : String(err));
  }
}
