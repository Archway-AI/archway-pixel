// init(): the CMP core plus the banner, once per page.
import { createCmp } from "./cmp.ts";
import type { Cmp, CmpConfig } from "./cmp.ts";
import { mountBanner } from "./banner/dom.ts";
import type { BannerOptions, MountedBanner } from "./banner/dom.ts";
import { getCmp, setCmp } from "./instance.ts";

export type InitConfig = CmpConfig & { /** Banner text, links and placement; `false` for no built-in banner (headless use). */ banner?: false | BannerOptions };
export type ArchwayCmp = Cmp & { /** Open the preferences layer, for a footer "Privacy settings" link. */ showPreferences(): void; banner(): MountedBanner | null };

/** Start the CMP for this page and mount the banner. A second call returns the first instance unchanged. */
export function init(config: InitConfig = {}, win: Window = window): ArchwayCmp {
  const existing = getCmp(win) as ArchwayCmp | null;
  if (existing) {
    try { config.onError?.(new Error("ArchwayCMP.init() was already called; returning the existing instance"), "init"); } catch { /* ignore */ }
    return existing;
  }
  const cmp = createCmp(config, win);
  let banner: MountedBanner | null = null;
  const mount = () => {
    try {
      if (config.banner === false || banner) return;
      banner = mountBanner(cmp, config.banner ?? {});
    } catch (e) {
      try { config.onError?.(e, "banner"); } catch { /* ignore */ }
    }
  };
  try {
    if (config.banner !== false && win.document) {
      if (win.document.body) mount();
      else win.document.addEventListener("DOMContentLoaded", mount, { once: true });
    }
  } catch (e) {
    try { config.onError?.(e, "banner"); } catch { /* ignore */ }
  }
  const destroy = cmp.destroy;
  const handle: ArchwayCmp = Object.assign(cmp, {
    showPreferences: () => banner?.openPreferences(),
    banner: () => banner,
    destroy() { banner?.destroy(); banner = null; destroy(); setCmp(win, null); },
  });
  setCmp(win, handle);
  return handle;
}
