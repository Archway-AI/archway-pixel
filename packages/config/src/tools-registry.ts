import { PACKAGE_VERSION, PIXEL_CONFIG_SCHEMA_ID } from "./engine.ts";

export type PixelMcpToolSpec = {
  readonly name: string;
  readonly description: string;
  readonly readOnly: boolean;
  readonly approvalRequired: boolean;
  readonly inputSchema: Record<string, unknown>;
};

export type PixelMcpManifest = {
  readonly schema: "archway.mcp.v1";
  readonly server: {
    readonly name: "archway-pixel";
    readonly version: string;
    readonly configSchema: typeof PIXEL_CONFIG_SCHEMA_ID;
  };
  readonly tools: readonly PixelMcpToolSpec[];
};

export const PIXEL_MCP_TOOLS: readonly PixelMcpToolSpec[] = Object.freeze([
  {
    name: "pixel_config_schema",
    description: "Return the draft-2020-12 JSON Schema for archway.pixel.config.v1.",
    readOnly: true,
    approvalRequired: false,
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
  },
  {
    name: "pixel_config_export",
    description: "Export canonical Pixel and CMP configuration JSON with deterministic content_sha256 and revision.",
    readOnly: true,
    approvalRequired: false,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        file: { type: "string", description: "Optional path to a local config JSON state file." },
      },
    },
  },
  {
    name: "pixel_config_validate",
    description: "Validate a Pixel and CMP configuration document (plus optional overlay) without side effects.",
    readOnly: true,
    approvalRequired: false,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["config"],
      properties: {
        config: { type: "object" },
        overlay: { type: "object" },
      },
    },
  },
  {
    name: "pixel_config_diff",
    description: "Compute a deterministic resource diff, risk summary, and plan_hash between current and desired configs.",
    readOnly: true,
    approvalRequired: false,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["desired"],
      properties: {
        current: { type: "object" },
        desired: { type: "object" },
        overlay: { type: "object" },
        prune: { type: "boolean", default: false },
      },
    },
  },
  {
    name: "pixel_config_apply",
    description: "Apply a validated Pixel and CMP config. Defaults to dry_run: true; mutation requires confirm: true and matching plan_hash.",
    readOnly: false,
    approvalRequired: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["desired"],
      properties: {
        file: { type: "string", description: "Optional target config JSON file for persisted apply." },
        current: { type: "object" },
        desired: { type: "object" },
        overlay: { type: "object" },
        dry_run: { type: "boolean", default: true },
        confirm: { type: "boolean", default: false },
        plan_hash: { type: "string" },
        expected_revision: { type: "string" },
        prune: { type: "boolean", default: false },
      },
    },
  },
  {
    name: "pixel_config_compile",
    description: "Compile a validated archway.pixel.config.v1 document into runtime PixelConfig, ShopifyConfig, CMP InitConfig, and banner CSS variables.",
    readOnly: true,
    approvalRequired: false,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["config"],
      properties: {
        config: { type: "object" },
        overlay: { type: "object" },
      },
    },
  },
  {
    name: "pixel_permissions_audit",
    description: "Audit an agent pack directory permissions.json and mcp.json against default-deny and approval-gate policy.",
    readOnly: true,
    approvalRequired: false,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["dir"],
      properties: {
        dir: { type: "string" },
      },
    },
  },
  {
    name: "pixel_pack_verify",
    description: "Verify an agent pack directory: zero symlinks, SHA-256 manifest integrity, schema validity, permissions audit, and zero raw secrets.",
    readOnly: true,
    approvalRequired: false,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["dir"],
      properties: {
        dir: { type: "string" },
      },
    },
  },
]);

export function getPixelMcpManifest(): PixelMcpManifest {
  return {
    schema: "archway.mcp.v1",
    server: {
      name: "archway-pixel",
      version: PACKAGE_VERSION,
      configSchema: PIXEL_CONFIG_SCHEMA_ID,
    },
    tools: PIXEL_MCP_TOOLS,
  };
}
