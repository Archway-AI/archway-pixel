/** @typedef {{ country?: string | null, subdivision?: string | null }} Region */
/** @typedef {{ id: string, version: number, experience: 'opt-in' | 'privacy-link', locale: string }} RegionalPolicy */

// The EEA consists of the EU members plus Iceland, Liechtenstein and Norway.
// https://www.efta.int/eea-relations-eu/eea-institutions-two-pillar-structure/eea-efta-states
const eea = new Set(
  'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO'.split(
    ' '
  )
)
const subdivisions = new Map([
  [
    'US',
    new Set(
      (
        'AK AL AR AZ CA CO CT DC DE FL GA HI IA ID IL IN KS KY LA MA MD ME MI MN MO MS ' +
        'MT NC ND NE NH NJ NM NV NY OH OK OR PA RI SC SD TN TX UT VA VT WA WI WV WY AS GU MP PR UM VI'
      ).split(' ')
    ),
  ],
  ['CA', new Set('AB BC MB NB NL NS NT NU ON PE QC SK YT'.split(' '))],
])

/** @param {string} id @param {RegionalPolicy['experience']} experience @param {string} [locale] @returns {Readonly<RegionalPolicy>} */
function profile(id, experience, locale = 'en') {
  return Object.freeze({ id, version: 1, experience, locale })
}
const fallback = profile('fallback', 'opt-in')
const eeaPolicy = profile('eea', 'opt-in')
const countries = new Map([
  ['GB', profile('uk', 'opt-in')],
  ['US', profile('us', 'privacy-link')],
  ['CA', profile('ca', 'opt-in')],
  ['MX', profile('mx', 'opt-in', 'es')],
])
const specific = new Map([
  ['US-CA', profile('us-ca', 'privacy-link')],
  ['US-CO', profile('us-co', 'privacy-link')],
  ['CA-QC', profile('ca-qc', 'opt-in', 'fr')],
])

/**
 * Select a notice from coarse, publisher-trusted server geolocation. Selection only
 * affects presentation. Optional destinations still require a committed affirmative choice.
 * Bind each override to a qualified US/CA subdivision and a versioned policy of the
 * same name (e.g. US-NY → us-ny). Update its version when changing the policy.
 * @param {{subdivisionOverrides?: Record<string, RegionalPolicy>}} [options]
 */
export function createRegionalPolicySelector({ subdivisionOverrides = {} } = {}) {
  const policies = new Map(specific)
  for (const [key, value] of Object.entries(subdivisionOverrides)) {
    const parts = /^(US|CA)-([A-Z]{2})$/.exec(key)
    if (!parts || !subdivisions.get(parts[1])?.has(parts[2]))
      throw new TypeError('Expected a qualified US or Canadian subdivision: ' + key)
    if (
      value?.id !== key.toLowerCase() ||
      !Number.isSafeInteger(value.version) ||
      value.version < 1 ||
      !['opt-in', 'privacy-link'].includes(value.experience) ||
      typeof value.locale !== 'string' ||
      Intl.getCanonicalLocales(value.locale)[0] !== value.locale
    )
      throw new TypeError('Invalid regional policy for ' + key)
    const { id, version, experience, locale } = value
    const previous = specific.get(key)
    if (
      previous &&
      version === previous.version &&
      (experience !== previous.experience || locale !== previous.locale)
    )
      throw new TypeError('Change the policy version for ' + key)
    policies.set(key, Object.freeze({ id, version, experience, locale }))
  }

  /** @param {Region | null} [region] */
  function select(region = {}) {
    if (typeof region?.country !== 'string' || !/^[a-z]{2}$/i.test(region.country)) return fallback
    const country = region.country.toUpperCase()
    let subdivision
    if (region.subdivision != null) {
      const parts =
        typeof region.subdivision === 'string' &&
        /^(?:([a-z]{2})-)?([a-z0-9]{1,3})$/i.exec(region.subdivision)
      if (!parts || (parts[1] && parts[1].toUpperCase() !== country)) return fallback
      subdivision = parts[2].toUpperCase()
    }
    const known = subdivisions.get(country)
    if (known) {
      if (!subdivision || !known.has(subdivision)) return fallback
      const override = policies.get(country + '-' + subdivision)
      if (override) return override
    }
    return eea.has(country) ? eeaPolicy : (countries.get(country) ?? fallback)
  }
  const byId = new Map(
    [fallback, eeaPolicy, ...countries.values(), ...policies.values()].map((policy) => [
      policy.id,
      policy,
    ])
  )
  // Background dispatch resolves its service-owned receipt against this publisher's current rules.
  // Returning null for a retired id lets the caller deny a stale receipt.
  return Object.freeze(
    Object.assign(select, { byId: (/** @type {string} */ id) => byId.get(id) ?? null })
  )
}

export const selectRegionalPolicy = createRegionalPolicySelector()

/**
 * The publisher must select the ingress in server configuration after verifying it
 * replaces client-supplied geolocation headers and is the only path to the handler.
 * A client-supplied Host, forwarded IP, query parameter or cookie cannot attest this.
 * https://vercel.com/docs/headers/request-headers
 * @param {Headers} headers
 * @param {{trustedIngress?: 'vercel'}} [options]
 * @returns {Region}
 */
export function readEdgeRegion(headers, { trustedIngress } = {}) {
  if (trustedIngress !== 'vercel') return {}
  return {
    country: headers.get('x-vercel-ip-country'),
    subdivision: headers.get('x-vercel-ip-country-region'),
  }
}
