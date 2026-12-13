/** @typedef {{ analytics?: boolean, adStorage?: boolean, adUserData?: boolean, adPersonalization?: boolean, marketing?: boolean, preferences?: boolean, saleOfData?: boolean }} Settings */

/** Compose default and update commands for gtag.js, or values for GTM's template consent API.
 * Grant each Google permission independently and only for a disclosed use.
 * @param {Settings} [settings]
 */
export function googleConsent(settings = {}) {
  /** @param {boolean | undefined} flag */
  const value = (flag) => (flag === true ? 'granted' : 'denied')
  return {
    analytics_storage: value(settings.analytics),
    ad_storage: value(settings.adStorage),
    ad_user_data: value(settings.adUserData),
    ad_personalization: value(settings.adPersonalization),
  }
}

/** Only transmit fields that the merchant's notice governs. The caller must
 * supply its actual headless checkout configuration when Shopify requires it.
 * @param {Settings} settings
 */
export function shopifyConsent(settings) {
  return {
    analytics: settings.analytics === true,
    marketing: settings.marketing === true,
    preferences: settings.preferences === true,
    sale_of_data: settings.saleOfData === true,
  }
}
