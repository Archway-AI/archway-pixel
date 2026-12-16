import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname } from "node:path";
import {
  ConfigApplyError,
  applyPixelConfig,
  canonicalJson,
  canonicalizePixelConfig,
  createDefaultPixelConfig,
  diffPixelConfig,
  getPixelConfigJsonSchema,
  mergeRawConfigOverlay,
  revisionForDocument,
  sha256Hex,
  validatePixelConfig,
  type PixelConfigDocument,
  type PixelConfigInput,
} from "./engine.ts";
import { isPlainObject } from "./secrets.ts";
import { getPixelMcpManifest } from "./tools-registry.ts";

export interface PixelConfigStore {
  read(): Promise<PixelConfigDocument>;
  write(doc: PixelConfigDocument): Promise<void>;
  compareAndSwap?(expectedRevision: string, next: PixelConfigDocument): Promise<boolean>;
}

export function createInMemoryConfigStore(initial: PixelConfigInput = createDefaultPixelConfig()): PixelConfigStore {
  let current = canonicalizePixelConfig(initial);
  return {
    async read() {
      return structuredClone(current);
    },
    async write(doc) {
      current = canonicalizePixelConfig(doc);
    },
    async compareAndSwap(expectedRevision, next) {
      if (revisionForDocument(current) !== expectedRevision) return false;
      current = canonicalizePixelConfig(next);
      return true;
    },
  };
}

export function createFileConfigStore(
  filePath: string,
  initial: PixelConfigInput = createDefaultPixelConfig(),
): PixelConfigStore {
  const readCurrent = (): PixelConfigDocument => {
    if (!existsSync(filePath)) return canonicalizePixelConfig(initial);
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as PixelConfigInput;
    return canonicalizePixelConfig(parsed);
  };
  const writeAtomic = (doc: PixelConfigDocument): void => {
    const canonical = canonicalizePixelConfig(doc);
    mkdirSync(dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
    writeFileSync(tmp, `${JSON.stringify(canonical, null, 2)}\n`, "utf8");
    renameSync(tmp, filePath);
  };
  return {
    async read() {
      return readCurrent();
    },
    async write(doc) {
      writeAtomic(doc);
    },
    async compareAndSwap(expectedRevision, next) {
      if (revisionForDocument(readCurrent()) !== expectedRevision) return false;
      writeAtomic(next);
      return true;
    },
  };
}

export type HttpRequest = {
  method: string;
  path: string;
  headers?: Record<string, string | undefined>;
  body?: unknown;
};

export type HttpResponse = {
  status: number;
  headers: Record<string, string>;
  body: unknown;
};

type CachedIdempotencyRecord = {
  fingerprint: string;
  response: HttpResponse;
};

function readHeader(headers: Record<string, string | undefined> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && typeof v === "string" && v.trim()) return v.trim();
  }
  return undefined;
}

function jsonResponse(status: number, body: unknown, extraHeaders: Record<string, string> = {}): HttpResponse {
  return {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
    body,
  };
}

function errorResponse(status: number, code: string, message: string): HttpResponse {
  return jsonResponse(status, { error: { code, message } });
}

export function createPixelConfigHttpHandler(options: { store: PixelConfigStore }) {
  const idempotencyCache = new Map<string, CachedIdempotencyRecord>();
  let applyTail: Promise<void> = Promise.resolve();

  const runSerialized = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = applyTail.then(fn, fn);
    applyTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  return async function handleRequest(req: HttpRequest): Promise<HttpResponse> {
    const method = req.method.toUpperCase();
    const path = req.path.split("?")[0] ?? req.path;

    if (method === "GET" && path === "/v1/config/schema.json") {
      return jsonResponse(200, getPixelConfigJsonSchema());
    }

    if (method === "GET" && path === "/mcp/manifest") {
      return jsonResponse(200, getPixelMcpManifest());
    }

    if (method === "GET" && path === "/v1/config/export") {
      const current = await options.store.read();
      const revision = revisionForDocument(current);
      return jsonResponse(
        200,
        {
          revision,
          content_sha256: current.content_sha256,
          config: current,
        },
        { etag: revision },
      );
    }

    if (method === "POST" && path === "/v1/config/validate") {
      const payload = isPlainObject(req.body) && "config" in req.body ? req.body.config : req.body;
      const overlay = isPlainObject(req.body) && isPlainObject(req.body.overlay) ? req.body.overlay : null;
      if (overlay) {
        const baseCheck = validatePixelConfig(payload);
        if (!baseCheck.valid || !baseCheck.canonical) {
          return jsonResponse(200, { valid: false, issues: baseCheck.issues, warnings: baseCheck.warnings, content_sha256: null });
        }
        const merged = mergeRawConfigOverlay(baseCheck.canonical, overlay);
        const mergedCheck = validatePixelConfig(merged);
        return jsonResponse(200, {
          valid: mergedCheck.valid,
          issues: mergedCheck.issues,
          warnings: mergedCheck.warnings,
          content_sha256: mergedCheck.canonical?.content_sha256 ?? null,
        });
      }
      const checked = validatePixelConfig(payload);
      return jsonResponse(200, {
        valid: checked.valid,
        issues: checked.issues,
        warnings: checked.warnings,
        content_sha256: checked.canonical?.content_sha256 ?? null,
      });
    }

    if (method === "POST" && path === "/v1/config/diff") {
      if (!isPlainObject(req.body)) {
        return errorResponse(400, "INVALID_BODY", "Request body must be a JSON object");
      }
      const current = await options.store.read();
      const rawDesired = "config" in req.body ? req.body.config : req.body;
      const overlay = isPlainObject(req.body.overlay) ? req.body.overlay : null;
      const prune = req.body.prune === true;

      const baseCheck = validatePixelConfig(rawDesired);
      if (!baseCheck.valid || !baseCheck.canonical) {
        return jsonResponse(400, {
          error: { code: "CONFIG_INVALID", message: "Desired config failed validation" },
          issues: baseCheck.issues,
          warnings: baseCheck.warnings,
        });
      }
      const desiredCandidate = overlay ? mergeRawConfigOverlay(baseCheck.canonical, overlay) : baseCheck.canonical;
      const desiredCheck = validatePixelConfig(desiredCandidate);
      if (!desiredCheck.valid || !desiredCheck.canonical) {
        return jsonResponse(400, {
          error: { code: "CONFIG_INVALID", message: "Merged config failed validation" },
          issues: desiredCheck.issues,
          warnings: desiredCheck.warnings,
        });
      }
      const plan = diffPixelConfig(current, desiredCheck.canonical, { prune });
      return jsonResponse(200, plan);
    }

    if (method === "POST" && path === "/v1/config/apply") {
      if (!isPlainObject(req.body)) {
        return errorResponse(400, "INVALID_BODY", "Request body must be a JSON object");
      }
      const dryRun = req.body.dry_run !== false;
      const prune = req.body.prune === true;
      const rawDesired = "config" in req.body ? req.body.config : req.body;
      const overlay = isPlainObject(req.body.overlay) ? req.body.overlay : null;
      const expectedRevision =
        typeof req.body.expected_revision === "string"
          ? req.body.expected_revision
          : readHeader(req.headers, "if-match");
      const expectedPlanHash = typeof req.body.plan_hash === "string" ? req.body.plan_hash : undefined;
      const idempotencyKey = readHeader(req.headers, "idempotency-key");

      const executeApply = async (): Promise<HttpResponse> => {
        const fingerprint = sha256Hex(
          canonicalJson({
            rawDesired,
            overlay,
            dryRun,
            prune,
            expectedRevision: expectedRevision ?? null,
            expectedPlanHash: expectedPlanHash ?? null,
          }),
        );

        if (!dryRun && idempotencyKey) {
          const cached = idempotencyCache.get(idempotencyKey);
          if (cached) {
            if (cached.fingerprint !== fingerprint) {
              return errorResponse(409, "IDEMPOTENCY_CONFLICT", "Idempotency-Key was already used with a different request payload");
            }
            return jsonResponse(
              cached.response.status,
              { ...(cached.response.body as Record<string, unknown>), idempotent_replay: true },
              cached.response.headers,
            );
          }
        }

        const baseCheck = validatePixelConfig(rawDesired);
        if (!baseCheck.valid || !baseCheck.canonical) {
          return jsonResponse(400, {
            error: { code: "CONFIG_INVALID", message: "Desired config failed validation" },
            issues: baseCheck.issues,
            warnings: baseCheck.warnings,
          });
        }
        const desiredCandidate = overlay ? mergeRawConfigOverlay(baseCheck.canonical, overlay) : baseCheck.canonical;
        const desiredCheck = validatePixelConfig(desiredCandidate);
        if (!desiredCheck.valid || !desiredCheck.canonical) {
          return jsonResponse(400, {
            error: { code: "CONFIG_INVALID", message: "Merged config failed validation" },
            issues: desiredCheck.issues,
            warnings: desiredCheck.warnings,
          });
        }
        const current = await options.store.read();

        try {
          const receipt = applyPixelConfig(current, desiredCheck.canonical, {
            dryRun,
            expectedRevision,
            expectedPlanHash,
            prune,
          });
          if (!dryRun && receipt.applied) {
            if (options.store.compareAndSwap) {
              const swapped = await options.store.compareAndSwap(receipt.previous_revision, receipt.config);
              if (!swapped) {
                return errorResponse(
                  409,
                  "REVISION_MISMATCH",
                  "Concurrent modification detected before commit; re-fetch export and recompute diff",
                );
              }
            } else {
              await options.store.write(receipt.config);
            }
          }
          const response = jsonResponse(
            200,
            { ...receipt, idempotent_replay: false },
            { etag: receipt.revision },
          );
          if (!dryRun && idempotencyKey) {
            idempotencyCache.set(idempotencyKey, { fingerprint, response });
          }
          return response;
        } catch (err) {
          if (err instanceof ConfigApplyError) {
            return errorResponse(err.status, err.code, err.message);
          }
          throw err;
        }
      };

      return dryRun ? executeApply() : runSerialized(executeApply);
    }

    return errorResponse(404, "NOT_FOUND", `Route not found: ${method} ${path}`);
  };
}

const MAX_BODY_BYTES = 1024 * 1024;

export function toNodeHttpListener(handler: (req: HttpRequest) => Promise<HttpResponse>) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    void (async () => {
      try {
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of req) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buf.length;
          if (total > MAX_BODY_BYTES) {
            res.writeHead(413, { "content-type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ error: { code: "BODY_TOO_LARGE", message: "Request body exceeds 1 MiB limit" } }));
            return;
          }
          chunks.push(buf);
        }
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        let body: unknown;
        if (raw.length > 0) {
          try {
            body = JSON.parse(raw);
          } catch {
            res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ error: { code: "INVALID_JSON", message: "Request body is not valid JSON" } }));
            return;
          }
        }
        const headers: Record<string, string | undefined> = {};
        for (const [k, v] of Object.entries(req.headers)) {
          headers[k] = Array.isArray(v) ? v.join(",") : v;
        }
        const out = await handler({
          method: req.method ?? "GET",
          path: req.url ?? "/",
          headers,
          body,
        });
        res.writeHead(out.status, out.headers);
        res.end(JSON.stringify(out.body));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Internal error";
        res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: { code: "INTERNAL_ERROR", message: msg } }));
      }
    })();
  };
}
