export type SecretRef = {
  readonly $secretRef: string;
};

export const SECRET_REF_PATTERN = /^(env|custody|vault|doppler):[A-Za-z0-9_./:-]{1,128}$/;

export type SecretFinding = {
  readonly path: string;
  readonly rule: string;
};

const RAW_SECRET_RULES: ReadonlyArray<{ readonly rule: string; readonly pattern: RegExp }> = [
  { rule: "stripe_key", pattern: /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{12,}\b/ },
  { rule: "shopify_token", pattern: /\b(?:shpat|shpca|shppa|shpss)_[A-Za-z0-9]{16,}\b/ },
  { rule: "github_token", pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { rule: "github_fine_grained_token", pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { rule: "aws_access_key", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { rule: "slack_token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { rule: "jwt_token", pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/ },
  { rule: "auth_header_credential", pattern: /\b(?:Bearer|Basic)\s+[A-Za-z0-9+/_=-]{16,}\b/i },
  { rule: "pem_private_key", pattern: /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/ },
  { rule: "archway_api_key", pattern: /\barch_(?:live|test|sk)_[A-Za-z0-9_-]{16,}\b/ },
];

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function isSecretRefObject(value: unknown): value is SecretRef {
  return (
    isPlainObject(value) &&
    Object.keys(value).length === 1 &&
    typeof value.$secretRef === "string"
  );
}

export function isValidSecretRef(value: unknown): value is SecretRef {
  return isSecretRefObject(value) && SECRET_REF_PATTERN.test(value.$secretRef);
}

export function scanStringForRawSecrets(
  value: string,
  exemptValues: ReadonlySet<string> = new Set(),
): string | null {
  if (exemptValues.has(value)) return null;
  let candidate = value;
  for (const exempt of exemptValues) {
    if (exempt && candidate.includes(exempt)) {
      candidate = candidate.split(exempt).join("");
    }
  }
  for (const { rule, pattern } of RAW_SECRET_RULES) {
    if (pattern.test(candidate)) return rule;
  }
  return null;
}

export function scanValueForRawSecrets(
  value: unknown,
  basePath = "",
  exemptValues: ReadonlySet<string> = new Set(),
): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const visit = (node: unknown, path: string): void => {
    if (typeof node === "string") {
      const rule = scanStringForRawSecrets(node, exemptValues);
      if (rule) findings.push({ path: path || "$", rule });
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        visit(node[i], path ? `${path}[${i}]` : `[${i}]`);
      }
      return;
    }
    if (isPlainObject(node)) {
      if (isSecretRefObject(node)) return;
      for (const key of Object.keys(node).sort()) {
        visit(node[key], path ? `${path}.${key}` : key);
      }
    }
  };
  visit(value, basePath);
  return findings;
}

export function resolveSecretRef(
  ref: SecretRef | null | undefined,
  secrets: Readonly<Record<string, string | undefined>> = {},
  options: { allowProcessEnv?: boolean } = {},
): string | undefined {
  if (!ref) return undefined;
  if (Object.hasOwn(secrets, ref.$secretRef)) {
    return secrets[ref.$secretRef];
  }
  if (ref.$secretRef.startsWith("env:")) {
    const envName = ref.$secretRef.slice(4);
    if (Object.hasOwn(secrets, envName)) return secrets[envName];
    if (options.allowProcessEnv === true) return process.env[envName];
  }
  return undefined;
}
