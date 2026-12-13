// Runtime constants of the spec that browser bundles need (schema.ts holds zod and must not be bundled). A test keeps EVENT_NAMES equal to the keys of
// schema.ts's EVENT_PROPERTIES, so the list cannot drift from the schema.
export const PROTOCOL_VERSION = "archway.event.v1";
export const SERVER_ONLY_EVENTS: readonly string[] = ["refund_issued"];

/** The documented event names, and the only names `pixel.track` takes. Any other name is a custom event, sent only through `pixel.custom`. */
export const EVENT_NAMES = [
  "product_viewed", "product_list_viewed", "product_list_item_selected", "promotion_viewed", "promotion_selected", "search_submitted", "product_added", "product_removed",
  "product_added_to_wishlist", "cart_viewed", "coupon_applied", "coupon_removed", "checkout_started", "checkout_contact_info_submitted", "checkout_address_info_submitted",
  "checkout_shipping_info_submitted", "payment_info_submitted", "purchase_observed", "refund_issued",
  "user_signed_up", "user_logged_in", "lead_submitted", "form_submitted",
  "video_started", "video_progress", "video_completed", "file_downloaded",
  "message_impression", "message_clicked", "message_dismissed", "experiment_exposed",
] as const;
const NAMES: ReadonlySet<string> = new Set(EVENT_NAMES);
export const isEventName = (name: string): boolean => NAMES.has(name);

const POISON_ID = /^(?:null|undefined|none|nil|nan|anonymous|anon|guest|unknown|n\/a|na|-1|false|true|[0-]+)$/i;
/** Coerces placeholder/poison identity strings (e.g. "null", "0", nil UUID) to null so buggy templates never collapse user graphs. */
export const sanitizeId = (v: string | null | undefined): string | null => {
  const s = typeof v === "string" ? v.trim() : "";
  return !s || POISON_ID.test(s) ? null : s;
};

/** A custom event's name: a letter, then letters, digits and `_ . : -`, up to 64 characters (Shopify's `my_app:thing` fits), and not a documented name. In the JSON Schema this is a pattern. */
export const CUSTOM_NAME_SOURCE = `^(?!(?:${EVENT_NAMES.join("|")})$)[A-Za-z][A-Za-z0-9_.:-]{0,63}$`;
const CUSTOM_NAME = new RegExp(CUSTOM_NAME_SOURCE);
export const isCustomName = (name: unknown): name is string => typeof name === "string" && CUSTOM_NAME.test(name);

/**
 * ISO 4217 currency codes the pixel accepts: the 155 active national currencies of the SIX "list one" publication of 2026-09-17 (no funds, metals or test codes), plus the codes
 * Shopify's `CurrencyCode` enum still lists that ISO 4217 has since withdrawn (ANG, BGN, BYR, HRK, LTL, LVL, SLL, STD, VEF). A store on one of those is not dropped silently.
 * Shopify's enum also has CFA, CFP, NIS, JEP, KID and XXX, which are not ISO 4217 codes: an event with one of them is dropped.
 */
export const ISO_4217 = (
  "AEDAFNALLAMDANGAOAARSAUDAWGAZNBAMBBDBDTBGNBHDBIFBMDBNDBOBBRLBSDBTNBWPBYNBYR" +
  "BZDCADCDFCHFCLPCNYCOPCRCCUPCVECZKDJFDKKDOPDZDEGPERNETBEURFJDFKPGBPGELGHSGIP" +
  "GMDGNFGTQGYDHKDHNLHRKHTGHUFIDRILSINRIQDIRRISKJMDJODJPYKESKGSKHRKMFKPWKRWKWD" +
  "KYDKZTLAKLBPLKRLRDLSLLTLLVLLYDMADMDLMGAMKDMMKMNTMOPMRUMURMVRMWKMXNMYRMZNNAD" +
  "NGNNIONOKNPRNZDOMRPABPENPGKPHPPKRPLNPYGQARRONRSDRUBRWFSARSBDSCRSDGSEKSGDSHP" +
  "SLESLLSOSSRDSSPSTDSTNSVCSYPSZLTHBTJSTMTTNDTOPTRYTTDTWDTZSUAHUGXUSDUYUUZSVED" +
  "VEFVESVNDVUVWSTXAFXCDXCGXOFXPFYERZARZMWZWG"
).match(/.../g) as unknown as readonly [string, ...string[]];
