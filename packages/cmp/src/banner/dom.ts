// Vanilla DOM renderer for the banner controller. Accessible: role="dialog" with aria-modal and aria-labelledby/-describedby,
// a focus trap, Escape closes the preferences layer only, focus returns to the opener, real labelled checkboxes with role="switch",
// a polite live region, and theming by CSS variables only (archway-cmp.css). Text and links come from config.
import type { Cmp } from "../cmp.ts";
import type { Category } from "../types.ts";
import { createBannerController, visibleCategories } from "./controller.ts";
import type { BannerController, BannerState, BannerView } from "./controller.ts";
import { resolveText } from "./text.ts";
import type { BannerLink, BannerTextInput } from "./text.ts";

export type BannerOptions = {
  text?: BannerTextInput;
  /** Policy links shown in both layers, for example the privacy policy and cookie policy pages. */
  links?: BannerLink[];
  /** Where to render. Default: document.body. */
  container?: HTMLElement;
  /** Show the built-in reopen control ("Your privacy choices" in opt-out regions, "Privacy settings" after a choice elsewhere). Default true. */
  reopen?: boolean;
};
export type MountedBanner = { controller: BannerController; root: HTMLElement; openPreferences(): void; destroy(): void };

let mounts = 0;
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function mountBanner(cmp: Cmp, options: BannerOptions = {}): MountedBanner {
  const doc = (options.container?.ownerDocument ?? document) as Document;
  const text = resolveText(options.text);
  const links = (options.links ?? []).filter((l) => l && typeof l.href === "string" && typeof l.label === "string");
  const id = `archway-cmp-${++mounts}`;
  const controller = createBannerController(cmp, text);

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, content?: string) => {
    const node = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (content !== undefined) node.textContent = content;
    return node;
  };
  const root = el("div", { class: "archway-cmp", "data-archway-cmp": "" });
  const live = el("div", { class: "archway-cmp-live", role: "status", "aria-live": "polite", "aria-atomic": "true" });
  const reopen = el("button", { type: "button", class: "archway-cmp-reopen", "aria-haspopup": "dialog", "data-archway-cmp-reopen": "" });
  const dialog = el("div", { class: "archway-cmp-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": `${id}-title`, "aria-describedby": `${id}-description`, hidden: "" });
  root.append(live, reopen, dialog);
  (options.container ?? doc.body).append(root);

  let opener: HTMLElement | null = null;
  let rendered: BannerView | null = null;

  const button = (label: string, action: string, variant: string) => {
    const b = el("button", { type: "button", class: `archway-cmp-button archway-cmp-button--${variant}`, "data-action": action }, label);
    b.addEventListener("click", () => controller.dispatch({ type: action } as Parameters<BannerController["dispatch"]>[0]));
    return b;
  };
  const header = (title: string, description: string) => {
    const h = el("h2", { id: `${id}-title`, class: "archway-cmp-title", tabindex: "-1" }, title);
    const p = el("p", { id: `${id}-description`, class: "archway-cmp-description" }, description);
    return [h, p];
  };
  const extras = (s: BannerState) => {
    const out: HTMLElement[] = [];
    if (s.gpc) out.push(el("p", { class: "archway-cmp-gpc" }, text.gpcNotice));
    if (links.length) {
      const ul = el("ul", { class: "archway-cmp-links" });
      for (const l of links) { const li = el("li"); li.append(el("a", { href: l.href }, l.label)); ul.append(li); }
      out.push(ul);
    }
    return out;
  };
  const toggle = (category: Category | "necessary", checked: boolean, disabled: boolean) => {
    const t = category === "necessary" ? text.necessary : text.categories[category];
    const row = el("div", { class: "archway-cmp-category", "data-category": category });
    const input = el("input", { type: "checkbox", role: "switch", id: `${id}-${category}`, "aria-describedby": `${id}-${category}-description` });
    input.checked = checked;
    input.disabled = disabled;
    if (category !== "necessary") input.addEventListener("change", () => controller.dispatch({ type: "toggle", category, value: input.checked }));
    row.append(input, el("label", { for: `${id}-${category}` }, t.label), el("p", { id: `${id}-${category}-description`, class: "archway-cmp-category-description" }, t.description));
    return row;
  };

  function renderLayer(s: BannerState) {
    dialog.replaceChildren();
    dialog.dataset.layer = s.view;
    if (s.view === "first-layer") {
      const actions = el("div", { class: "archway-cmp-actions" });
      actions.append(button(text.acceptAll, "acceptAll", "primary"), button(text.rejectAll, "rejectAll", "primary"), button(text.managePreferences, "customize", "secondary"));
      dialog.append(...header(text.title, text.description), ...extras(s), actions);
    } else if (s.view === "preferences") {
      const fieldset = el("fieldset", { class: "archway-cmp-categories" });
      fieldset.append(el("legend", { class: "archway-cmp-visually-hidden" }, text.preferencesTitle), toggle("necessary", true, true));
      for (const c of visibleCategories(s.model)) fieldset.append(toggle(c, s.draft[c], false));
      const actions = el("div", { class: "archway-cmp-actions" });
      actions.append(button(text.save, "save", "primary"), button(text.acceptAll, "acceptAll", "secondary"), button(text.rejectAll, "rejectAll", "secondary"));
      if (s.hasChoice) actions.append(button(text.withdraw, "withdraw", "secondary"));
      actions.append(button(text.back, "escape", "link"));
      dialog.append(...header(text.preferencesTitle, text.preferencesDescription), ...extras(s), fieldset, actions);
    }
  }

  function render(s: BannerState) {
    root.dataset.view = s.view;
    live.textContent = s.announcement;
    const showReopen = options.reopen !== false && s.view === "closed" && (s.model === "opt-out" || s.hasChoice);
    reopen.hidden = !showReopen;
    reopen.textContent = s.model === "opt-out" ? text.reopenOptOut : text.reopenOptIn;
    if (s.view === rendered) {
      for (const input of dialog.querySelectorAll<HTMLInputElement>("input[role=switch]:not([disabled])")) {
        const c = input.closest<HTMLElement>("[data-category]")?.dataset.category as Category | undefined;
        if (c && c in s.draft) input.checked = s.draft[c];
      }
      return;
    }
    const was = rendered;
    rendered = s.view;
    if (s.view === "closed") {
      dialog.hidden = true;
      dialog.replaceChildren();
      const target = opener && opener.isConnected && opener !== doc.body ? opener : !reopen.hidden ? reopen : null;
      opener = null;
      if (was !== null) target?.focus();
      return;
    }
    if (was === "closed" || was === null) {
      const active = doc.activeElement as HTMLElement | null;
      opener = active && active !== doc.body && !root.contains(active) ? active : active === reopen ? reopen : opener;
    }
    renderLayer(s);
    dialog.hidden = false;
    // aria-modal: move focus into the dialog; the heading announces which layer opened.
    dialog.querySelector<HTMLElement>(".archway-cmp-title")?.focus({ preventScroll: true });
  }

  const onKeydown = (event: KeyboardEvent) => {
    if (dialog.hidden) return;
    if (event.key === "Escape") { if (controller.getState().view === "preferences") { event.preventDefault(); controller.dispatch({ type: "escape" }); } return; }
    if (event.key !== "Tab") return;
    const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (!items.length) return;
    const first = items[0]!, last = items[items.length - 1]!;
    const active = doc.activeElement;
    if (event.shiftKey && (active === first || !dialog.contains(active))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (active === last || !dialog.contains(active))) { event.preventDefault(); first.focus(); }
  };
  // Keep focus inside the modal once the visitor is in it.
  const onFocusIn = (event: FocusEvent) => {
    if (dialog.hidden || dialog.contains(event.target as Node)) return;
    if (dialog.contains(doc.activeElement) || (event.relatedTarget && dialog.contains(event.relatedTarget as Node))) dialog.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  };
  reopen.addEventListener("click", () => { opener = reopen; controller.dispatch({ type: "reopen" }); });
  doc.addEventListener("keydown", onKeydown, true);
  doc.addEventListener("focusin", onFocusIn, true);
  const unsubscribe = controller.subscribe(render);
  render(controller.getState());

  return {
    controller,
    root,
    openPreferences: () => { const a = doc.activeElement as HTMLElement | null; if (a && a !== doc.body && !root.contains(a)) opener = a; controller.dispatch({ type: "reopen" }); },
    destroy() {
      unsubscribe();
      controller.destroy();
      doc.removeEventListener("keydown", onKeydown, true);
      doc.removeEventListener("focusin", onFocusIn, true);
      root.remove();
    },
  };
}
