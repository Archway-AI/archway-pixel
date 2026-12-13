export function readCookie(doc: Document, name: string): string | null {
  const found = new RegExp(`(?:^|;\\s*)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}=([^;]*)`).exec(doc.cookie || "");
  if (!found) return null;
  try { return decodeURIComponent(found[1]!); } catch { return found[1]!; }
}

export type CookieOptions = { maxAge: number; domain?: string };
export function writeCookie(doc: Document, name: string, value: string, o: CookieOptions): void {
  const secure = doc.location?.protocol === "https:" ? "; Secure" : "";
  doc.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${o.maxAge}; SameSite=Lax${o.domain ? `; Domain=${o.domain}` : ""}${secure}`;
}

/** Expires a cookie. A cookie is matched by name, path and domain, so it is expired both for the given domain and host-only (the page may have been configured differently when it wrote it). */
export function deleteCookie(doc: Document, name: string, domain?: string): void {
  try {
    for (const d of domain ? [domain, undefined] : [undefined]) writeCookie(doc, name, "", { maxAge: 0, domain: d });
  } catch { /* an opaque origin has no cookies */ }
}

export const randomId = (): string => globalThis.crypto.randomUUID();
