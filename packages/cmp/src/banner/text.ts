// Banner text and links. Everything visible comes from shop settings (config.banner.text / links); these English defaults
// reuse #395's reviewed button labels (ui/messages.mjs) and are only a fallback.
import { english } from "../ui/messages.mjs";
import type { Category } from "../types.ts";

export type CategoryText = { label: string; description: string };
export type BannerText = {
  title: string;
  description: string;
  acceptAll: string;
  rejectAll: string;
  managePreferences: string;
  preferencesTitle: string;
  preferencesDescription: string;
  save: string;
  withdraw: string;
  back: string;
  /** Reopen control after a choice in opt-in regions. */
  reopenOptIn: string;
  /** Always-visible reopen control in opt-out regions (Shopify-style). */
  reopenOptOut: string;
  necessary: CategoryText;
  categories: Record<Category, CategoryText>;
  gpcNotice: string;
  /** Live-region announcements. */
  saved: string;
  withdrawn: string;
  opened: string;
};
export type BannerLink = { label: string; href: string };
export type BannerTextInput = Partial<Omit<BannerText, "categories" | "necessary">> & { necessary?: Partial<CategoryText>; categories?: Partial<Record<Category, Partial<CategoryText>>> };

export const DEFAULT_TEXT: BannerText = {
  title: english.title,
  description: "We use cookies and similar technologies for analytics, marketing and to remember your preferences. Choose what you allow.",
  acceptAll: english.accept,
  rejectAll: english.reject,
  managePreferences: english.customize,
  preferencesTitle: english.details,
  preferencesDescription: "Necessary storage keeps the shop working and is always on. Turn each optional use on or off.",
  save: english.save,
  withdraw: english.withdraw,
  back: english.back,
  reopenOptIn: english.settings,
  reopenOptOut: english.title,
  necessary: { label: "Necessary", description: "Needed for the cart, checkout and security." },
  categories: {
    analytics: { label: "Analytics", description: "Measure visits and how the shop is used." },
    marketing: { label: "Marketing", description: "Measure and personalize advertising." },
    preferences: { label: "Preferences", description: "Remember choices such as language or region." },
    saleOfData: { label: "Sale or sharing of personal information", description: "Allow sharing with partners for targeted advertising." },
  },
  gpcNotice: "Your browser's Global Privacy Control signal is on, so sale, sharing and targeted advertising stay off.",
  saved: english.saved,
  withdrawn: "Consent withdrawn. Optional tracking is off.",
  opened: "Privacy choices opened.",
};

export function resolveText(input: BannerTextInput = {}): BannerText {
  const categories = { ...DEFAULT_TEXT.categories };
  for (const k of Object.keys(categories) as Category[]) categories[k] = { ...categories[k], ...(input.categories?.[k] ?? {}) };
  return { ...DEFAULT_TEXT, ...input, necessary: { ...DEFAULT_TEXT.necessary, ...(input.necessary ?? {}) }, categories };
}
