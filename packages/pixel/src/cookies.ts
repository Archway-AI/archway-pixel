export function readCookie(doc: Document | string, name: string): string | null {
  const pfx = `${name}=`;
  for (const p of (typeof doc === "string" ? doc : doc.cookie || "").split(";")) {
    const s = p.trimStart();
    if (s.startsWith(pfx)) {
      const v = s.slice(pfx.length);
      try { return decodeURIComponent(v); } catch { return v; }
    }
  }
  return null;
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
