// The `context` of a Shopify customer event: a snapshot of the top frame (compat.md section 2). Built from the window when the event is delivered.
import type { PixelContext } from "./types.ts";

export function pixelContext(win: Window = window): PixelContext {
  const loc = (l: Location) => ({ hash: l.hash, host: l.host, hostname: l.hostname, href: l.href, origin: l.origin, pathname: l.pathname, port: l.port, protocol: l.protocol, search: l.search });
  const { document: d, navigator: n, screen: s } = win;
  return {
    document: { characterSet: d.characterSet, location: loc(win.location), referrer: d.referrer, title: d.title },
    navigator: { cookieEnabled: n.cookieEnabled, language: n.language, languages: [...(n.languages ?? [])], userAgent: n.userAgent },
    window: {
      innerHeight: win.innerHeight, innerWidth: win.innerWidth, location: loc(win.location), origin: win.location.origin, outerHeight: win.outerHeight, outerWidth: win.outerWidth,
      pageXOffset: win.pageXOffset, pageYOffset: win.pageYOffset, screen: { height: s?.height ?? 0, width: s?.width ?? 0 }, screenX: win.screenX, screenY: win.screenY, scrollX: win.scrollX, scrollY: win.scrollY,
    },
  };
}
