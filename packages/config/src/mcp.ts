import { createInterface } from "node:readline";
import { existsSync, readFileSync } from "node:fs";
import {
  ConfigApplyError,
  PACKAGE_VERSION,
  applyPixelConfig,
  canonicalizePixelConfig,
  compileRuntimeConfigs,
  createDefaultPixelConfig,
  diffPixelConfig,
  getPixelConfigJsonSchema,
  mergeConfigOverlay,
  revisionForDocument,
  validatePixelConfig,
  type PixelConfigInput,
} from "./engine.ts";
import { auditPixelPermissions, verifyPixelAgentPack } from "./devex.ts";
import { createFileConfigStore } from "./http.ts";
import { isPlainObject } from "./secrets.ts";
import { PIXEL_MCP_TOOLS } from "./tools-registry.ts";

export type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
};

export type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

function toolOk(payload: unknown): { content: Array<{ type: "text"; text: string }> } {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
}

function toolErr(code: string, message: string, details?: unknown): { isError: true; content: Array<{ type: "text"; text: string }> } {
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify({ error: { code, message, ...(details ? { details } : {}) } }, null, 2) }],
  };
}

function readConfigOrDefault(filePath: string | undefined, inline: unknown): PixelConfigInput {
  if (isPlainObject(inline)) return inline as PixelConfigInput;
  if (typeof filePath === "string" && filePath.trim() && existsSync(filePath)) {
    return JSON.parse(readFileSync(filePath, "utf8")) as PixelConfigInput;
  }
  return createDefaultPixelConfig();
}

export async function handleMcpJsonRpcRequest(req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  if (req.id === undefined && req.method.startsWith("notifications/")) {
    return null;
  }
  const id = req.id ?? null;

  if (req.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "archway-pixel", version: PACKAGE_VERSION },
      },
    };
  }

  if (req.method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (req.method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        tools: PIXEL_MCP_TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: {
            readOnlyHint: t.readOnly,
            destructiveHint: !t.readOnly,
          },
        })),
      },
    };
  }

  if (req.method === "tools/call") {
    const params = isPlainObject(req.params) ? req.params : {};
    const name = typeof params.name === "string" ? params.name : "";
    const args = isPlainObject(params.arguments) ? params.arguments : {};

    try {
      switch (name) {
        case "pixel_config_schema":
          return { jsonrpc: "2.0", id, result: toolOk(getPixelConfigJsonSchema()) };

        case "pixel_config_export": {
          const doc = canonicalizePixelConfig(
            readConfigOrDefault(typeof args.file === "string" ? args.file : undefined, undefined),
          );
          return {
            jsonrpc: "2.0",
            id,
            result: toolOk({ revision: revisionForDocument(doc), content_sha256: doc.content_sha256, config: doc }),
          };
        }

        case "pixel_config_validate": {
          const base = validatePixelConfig(args.config);
          if (!base.valid || !base.canonical) {
            return {
              jsonrpc: "2.0",
              id,
              result: toolOk({ valid: false, issues: base.issues, warnings: base.warnings, content_sha256: null }),
            };
          }
          if (isPlainObject(args.overlay)) {
            const merged = mergeConfigOverlay(base.canonical, args.overlay);
            const checked = validatePixelConfig(merged);
            return {
              jsonrpc: "2.0",
              id,
              result: toolOk({
                valid: checked.valid,
                issues: checked.issues,
                warnings: checked.warnings,
                content_sha256: checked.canonical?.content_sha256 ?? null,
              }),
            };
          }
          return {
            jsonrpc: "2.0",
            id,
            result: toolOk({
              valid: true,
              issues: [],
              warnings: base.warnings,
              content_sha256: base.canonical.content_sha256,
            }),
          };
        }

        case "pixel_config_diff": {
          const current = readConfigOrDefault(undefined, args.current);
          const baseCheck = validatePixelConfig(args.desired);
          if (!baseCheck.valid || !baseCheck.canonical) {
            return { jsonrpc: "2.0", id, result: toolErr("CONFIG_INVALID", "Desired config failed validation", baseCheck.issues) };
          }
          const desired = isPlainObject(args.overlay)
            ? mergeConfigOverlay(baseCheck.canonical, args.overlay)
            : baseCheck.canonical;
          const plan = diffPixelConfig(current, desired, { prune: args.prune === true });
          return { jsonrpc: "2.0", id, result: toolOk(plan) };
        }

        case "pixel_config_apply": {
          const dryRun = args.dry_run !== false;
          const confirm = args.confirm === true;
          const planHash = typeof args.plan_hash === "string" ? args.plan_hash : undefined;
          if (!dryRun && (!confirm || !planHash)) {
            return {
              jsonrpc: "2.0",
              id,
              result: toolErr(
                "APPROVAL_REQUIRED",
                "Non-dry-run pixel_config_apply requires confirm: true and a matching plan_hash",
              ),
            };
          }
          const filePath = typeof args.file === "string" && args.file.trim() ? args.file.trim() : undefined;
          const current = readConfigOrDefault(filePath, args.current);
          const baseCheck = validatePixelConfig(args.desired);
          if (!baseCheck.valid || !baseCheck.canonical) {
            return { jsonrpc: "2.0", id, result: toolErr("CONFIG_INVALID", "Desired config failed validation", baseCheck.issues) };
          }
          const desired = isPlainObject(args.overlay)
            ? mergeConfigOverlay(baseCheck.canonical, args.overlay)
            : baseCheck.canonical;
          const receipt = applyPixelConfig(current, desired, {
            dryRun,
            expectedPlanHash: planHash,
            expectedRevision: typeof args.expected_revision === "string" ? args.expected_revision : undefined,
            prune: args.prune === true,
          });
          if (!dryRun && receipt.applied && filePath) {
            await createFileConfigStore(filePath).write(receipt.config);
          }
          return { jsonrpc: "2.0", id, result: toolOk(receipt) };
        }

        case "pixel_config_compile": {
          const baseCheck = validatePixelConfig(args.config);
          if (!baseCheck.valid || !baseCheck.canonical) {
            return { jsonrpc: "2.0", id, result: toolErr("CONFIG_INVALID", "Config failed validation", baseCheck.issues) };
          }
          const target = isPlainObject(args.overlay)
            ? mergeConfigOverlay(baseCheck.canonical, args.overlay)
            : baseCheck.canonical;
          return { jsonrpc: "2.0", id, result: toolOk(compileRuntimeConfigs(target)) };
        }

        case "pixel_permissions_audit": {
          if (typeof args.dir !== "string" || !args.dir.trim()) {
            return { jsonrpc: "2.0", id, result: toolErr("INVALID_ARGUMENT", "dir is required") };
          }
          return { jsonrpc: "2.0", id, result: toolOk(auditPixelPermissions(args.dir)) };
        }

        case "pixel_pack_verify": {
          if (typeof args.dir !== "string" || !args.dir.trim()) {
            return { jsonrpc: "2.0", id, result: toolErr("INVALID_ARGUMENT", "dir is required") };
          }
          return { jsonrpc: "2.0", id, result: toolOk(verifyPixelAgentPack(args.dir)) };
        }

        default:
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: `Unknown tool: ${name}` },
          };
      }
    } catch (err) {
      if (err instanceof ConfigApplyError) {
        return { jsonrpc: "2.0", id, result: toolErr(err.code, err.message) };
      }
      return {
        jsonrpc: "2.0",
        id,
        result: toolErr("TOOL_EXECUTION_ERROR", err instanceof Error ? err.message : String(err)),
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${req.method}` },
  };
}

export async function runStdioMcpServer(
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
): Promise<void> {
  const rl = createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: JsonRpcRequest;
    try {
      parsed = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      output.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`);
      continue;
    }
    const response = await handleMcpJsonRpcRequest(parsed);
    if (response) {
      output.write(`${JSON.stringify(response)}\n`);
    }
  }
}
