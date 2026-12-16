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
  mergeRawConfigOverlay,
  revisionForDocument,
  validatePixelConfig,
  type PixelConfigDocument,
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

export type McpServerOptions = {
  defaultConfigPath?: string;
};

function toolOk(payload: unknown): { content: Array<{ type: "text"; text: string }> } {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
}

function toolErr(
  code: string,
  message: string,
  details?: unknown,
): { isError: true; content: Array<{ type: "text"; text: string }> } {
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify({ error: { code, message, ...(details ? { details } : {}) } }, null, 2) }],
  };
}

function resolveDefaultConfigPath(options?: McpServerOptions): string | undefined {
  const configured = options?.defaultConfigPath ?? process.env.ARCHWAY_PIXEL_CONFIG;
  return typeof configured === "string" && configured.trim().length > 0 ? configured.trim() : undefined;
}

function resolveTargetFilePath(args: Record<string, unknown>, options?: McpServerOptions): string | undefined {
  if (typeof args.file === "string" && args.file.trim().length > 0) return args.file.trim();
  return resolveDefaultConfigPath(options);
}

function readConfigFromFileOrDefault(filePath: string | undefined): PixelConfigInput {
  if (filePath && existsSync(filePath)) {
    return JSON.parse(readFileSync(filePath, "utf8")) as PixelConfigInput;
  }
  return createDefaultPixelConfig();
}

function resolveDesiredDocument(
  rawDesired: unknown,
  rawOverlay: unknown,
): { ok: true; doc: PixelConfigDocument } | { ok: false; response: ReturnType<typeof toolErr> } {
  const baseCheck = validatePixelConfig(rawDesired);
  if (!baseCheck.valid || !baseCheck.canonical) {
    return {
      ok: false,
      response: toolErr("CONFIG_INVALID", "Desired config failed validation", baseCheck.issues),
    };
  }
  if (rawOverlay === undefined) return { ok: true, doc: baseCheck.canonical };
  if (!isPlainObject(rawOverlay)) {
    return {
      ok: false,
      response: toolErr("INVALID_OVERLAY", "overlay must be a JSON object"),
    };
  }
  const merged = mergeRawConfigOverlay(baseCheck.canonical, rawOverlay);
  const mergedCheck = validatePixelConfig(merged);
  if (!mergedCheck.valid || !mergedCheck.canonical) {
    return {
      ok: false,
      response: toolErr("CONFIG_INVALID", "Merged overlay config failed validation", mergedCheck.issues),
    };
  }
  return { ok: true, doc: mergedCheck.canonical };
}

function isValidRpcId(value: unknown): value is string | number | null {
  return value === null || typeof value === "string" || typeof value === "number";
}

export async function handleMcpJsonRpcRequest(
  rawReq: unknown,
  options: McpServerOptions = {},
): Promise<JsonRpcResponse | null> {
  if (!isPlainObject(rawReq)) {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
  }
  const hasId = Object.hasOwn(rawReq, "id") && rawReq.id !== undefined;
  const id = hasId && isValidRpcId(rawReq.id) ? rawReq.id : null;
  if (
    rawReq.jsonrpc !== "2.0" ||
    typeof rawReq.method !== "string" ||
    rawReq.method.length === 0 ||
    (hasId && !isValidRpcId(rawReq.id))
  ) {
    return { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request" } };
  }

  const method = rawReq.method;
  if (!hasId && method.startsWith("notifications/")) {
    return null;
  }

  if (method === "initialize") {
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

  if (method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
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

  if (method === "tools/call") {
    const params = isPlainObject(rawReq.params) ? rawReq.params : {};
    const name = typeof params.name === "string" ? params.name : "";
    const args = isPlainObject(params.arguments) ? params.arguments : {};

    try {
      switch (name) {
        case "pixel_config_schema":
          return { jsonrpc: "2.0", id, result: toolOk(getPixelConfigJsonSchema()) };

        case "pixel_config_export": {
          const targetFile = resolveTargetFilePath(args, options);
          const doc = canonicalizePixelConfig(readConfigFromFileOrDefault(targetFile));
          return {
            jsonrpc: "2.0",
            id,
            result: toolOk({
              revision: revisionForDocument(doc),
              content_sha256: doc.content_sha256,
              ...(targetFile ? { file: targetFile } : {}),
              config: doc,
            }),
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
          if (args.overlay !== undefined) {
            if (!isPlainObject(args.overlay)) {
              return {
                jsonrpc: "2.0",
                id,
                result: toolOk({
                  valid: false,
                  issues: [{ path: "overlay", code: "INVALID_OVERLAY", message: "overlay must be a JSON object" }],
                  warnings: base.warnings,
                  content_sha256: null,
                }),
              };
            }
            const merged = mergeRawConfigOverlay(base.canonical, args.overlay);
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
          const targetFile = resolveTargetFilePath(args, options);
          const current = isPlainObject(args.current)
            ? (args.current as PixelConfigInput)
            : readConfigFromFileOrDefault(targetFile);
          const resolved = resolveDesiredDocument(args.desired, args.overlay);
          if (!resolved.ok) return { jsonrpc: "2.0", id, result: resolved.response };
          const plan = diffPixelConfig(current, resolved.doc, { prune: args.prune === true });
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
          const targetFile = resolveTargetFilePath(args, options);
          if (!dryRun && !targetFile) {
            return {
              jsonrpc: "2.0",
              id,
              result: toolErr(
                "TARGET_STATE_REQUIRED",
                "Persisted pixel_config_apply requires file or ARCHWAY_PIXEL_CONFIG to be set",
              ),
            };
          }
          const current = targetFile
            ? readConfigFromFileOrDefault(targetFile)
            : isPlainObject(args.current)
              ? (args.current as PixelConfigInput)
              : createDefaultPixelConfig();

          const resolved = resolveDesiredDocument(args.desired, args.overlay);
          if (!resolved.ok) return { jsonrpc: "2.0", id, result: resolved.response };
          const receipt = applyPixelConfig(current, resolved.doc, {
            dryRun,
            expectedPlanHash: planHash,
            expectedRevision: typeof args.expected_revision === "string" ? args.expected_revision : undefined,
            prune: args.prune === true,
          });
          if (!dryRun && receipt.applied && targetFile) {
            const store = createFileConfigStore(targetFile);
            const swapped = await store.compareAndSwap!(receipt.previous_revision, receipt.config);
            if (!swapped) {
              return {
                jsonrpc: "2.0",
                id,
                result: toolErr("REVISION_MISMATCH", "Target file changed concurrently; re-run diff before apply"),
              };
            }
          }
          return { jsonrpc: "2.0", id, result: toolOk(receipt) };
        }

        case "pixel_config_compile": {
          const resolved = resolveDesiredDocument(args.config, args.overlay);
          if (!resolved.ok) return { jsonrpc: "2.0", id, result: resolved.response };
          return {
            jsonrpc: "2.0",
            id,
            result: toolOk(compileRuntimeConfigs(resolved.doc, { allowProcessEnv: false })),
          };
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
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

export async function runStdioMcpServer(
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
  options: McpServerOptions = {},
): Promise<void> {
  const rl = createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      output.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`);
      continue;
    }
    try {
      const response = await handleMcpJsonRpcRequest(parsed, options);
      if (response) {
        output.write(`${JSON.stringify(response)}\n`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Internal error";
      output.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message } })}\n`);
    }
  }
}
