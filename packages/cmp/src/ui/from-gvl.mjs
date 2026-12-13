import { applyPublisherRestrictions } from '../tcf/publisher.mjs'
import { english } from './messages.mjs'

function requireValue(condition, message) {
  if (!condition) throw new TypeError(message)
}
function text(value, field) {
  requireValue(typeof value === 'string' && value.trim().length > 0, `Missing ${field}`)
  return value
}
function httpsUrl(value) {
  const url = new URL(text(value, 'disclosure URL'))
  requireValue(
    url.protocol === 'https:' && !url.username && !url.password,
    'Expected an HTTPS disclosure URL'
  )
  return url.href
}
function ids(values, field) {
  requireValue(
    Array.isArray(values) &&
      values.every((id) => Number.isSafeInteger(id) && id > 0) &&
      new Set(values).size === values.length,
    `Invalid ${field} IDs`
  )
  return [...values].sort((a, b) => a - b)
}
function retention(vendor, basis, purposeIds) {
  const periods = vendor.dataRetention
  return Object.fromEntries(
    purposeIds.map((id) => {
      const days = periods?.[basis]?.[id] ?? periods?.stdRetention
      requireValue(
        Number.isSafeInteger(days) && days >= 0,
        `Missing retention for vendor ${vendor.id}, ${basis} ${id}`
      )
      return [id, days]
    })
  )
}
function localizedEntry(language, source, key, id) {
  const entry = language[key]?.[id]
  const original = source[key]?.[id]
  requireValue(
    entry?.id === id && original?.id === id,
    `Missing ${key} ${id} in selected language or GVL`
  )
  const illustrations = entry.illustrations ?? []
  const minimum = ['purposes', 'features', 'specialPurposes'].includes(key) ? 1 : 0
  requireValue(
    Array.isArray(illustrations) &&
      illustrations.length >= minimum &&
      illustrations.length === (original.illustrations ?? []).length,
    `Incomplete ${key} ${id} illustrations`
  )
  return {
    id,
    name: text(entry.name, 'name'),
    description: text(entry.description, 'description'),
    illustrations: illustrations.map((value) => text(value, 'illustration')),
  }
}
function storageFor(vendor, snapshot, language, copy) {
  const { messages, locale } = copy
  const source = httpsUrl(vendor.deviceStorageDisclosureUrl)
  requireValue(
    snapshot && httpsUrl(snapshot.url) === source && Array.isArray(snapshot.document?.disclosures),
    `Missing storage document for vendor ${vendor.id}`
  )
  const flags = ['usesCookies', 'usesNonCookieAccess', 'cookieRefresh']
  requireValue(
    flags.every((key) => typeof vendor[key] === 'boolean'),
    'Incomplete vendor storage declaration'
  )
  const number = (value, unit) =>
    new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(value)
  function duration(seconds) {
    requireValue(Number.isSafeInteger(seconds), 'Missing cookie duration')
    if (seconds <= 0) return messages.cookiesSession
    const interval =
      seconds % 86400 === 0 ? number(seconds / 86400, 'day') : number(seconds, 'second')
    return messages.cookieDuration.replace('{duration}', interval)
  }
  const summary = vendor.usesCookies
    ? [
        duration(vendor.cookieMaxAgeSeconds),
        messages[vendor.cookieRefresh ? 'refreshes' : 'noRefresh'],
      ]
    : [messages.cookiesOff]
  summary.push(messages[vendor.usesNonCookieAccess ? 'nonCookieYes' : 'nonCookieNo'])
  const details = []
  let hasCookie = false
  for (const item of snapshot.document.disclosures) {
    requireValue(['cookie', 'web', 'app'].includes(item.type), 'Invalid storage mechanism')
    if (item.type === 'app') continue // This installation describes websites only.
    const parts = [
      text(item.identifier, 'storage identifier'),
      copy.storageTypes?.[item.type] ?? item.type,
    ]
    if (item.type === 'cookie') {
      hasCookie = true
      requireValue(
        vendor.usesCookies &&
          typeof item.cookieRefresh === 'boolean' &&
          Number.isSafeInteger(item.maxAgeSeconds) &&
          item.maxAgeSeconds >= 0 &&
          item.maxAgeSeconds <= Math.max(0, vendor.cookieMaxAgeSeconds) &&
          (!item.cookieRefresh || vendor.cookieRefresh),
        'Conflicting cookie details'
      )
      parts.push(
        duration(item.maxAgeSeconds),
        messages[item.cookieRefresh ? 'refreshes' : 'noRefresh']
      )
    } else requireValue(vendor.usesNonCookieAccess, 'Conflicting non-cookie storage declaration')
    const domains = item.domains ?? (item.domain ? [item.domain] : [])
    requireValue(Array.isArray(domains), 'Invalid storage domains')
    if (domains.length)
      parts.push(
        `${messages.domains} — ${domains.map((domain) => text(domain, 'domain')).join(', ')}`
      )
    const storagePurposes = ids(item.purposes, 'storage purposes')
    const special = ids(item.specialPurposes ?? [], 'storage special purposes')
    if (!storagePurposes.length && !special.length)
      text(item.description, 'non-Framework storage description')
    for (const [key, values] of [
      ['purposes', storagePurposes],
      ['specialPurposes', special],
    ]) {
      for (const id of values) parts.push(text(language[key]?.[id]?.name, `storage ${key} ${id}`))
    }
    if (item.description) parts.push(text(item.description, 'storage description'))
    details.push(parts.join(' · '))
  }
  requireValue(
    !vendor.usesCookies || hasCookie,
    'Vendor declares cookies but its disclosure describes none'
  )
  return { storage: summary.join(' '), storageDetails: details, storageUrl: source }
}

// All inputs are supplied by the publisher's offline release process. Translation files have
// no language identifier, so the importer must bind their original locale to the document.
// No URL is fetched by this adapter. The UI only navigates to a disclosure after a user click.
export function buildGvlNotice({
  gvl,
  disclosedVendorIds,
  publisherRestrictions = [],
  copy,
  translation,
  storageDisclosures,
}) {
  requireValue(
    gvl?.gvlSpecificationVersion === 3 &&
      gvl.tcfPolicyVersion === 5 &&
      Number.isInteger(gvl.vendorListVersion) &&
      gvl.vendorListVersion >= 1 &&
      gvl.vendorListVersion <= 4095,
    'Unsupported GVL version'
  )
  const locale = Intl.getCanonicalLocales(text(copy?.locale, 'locale'))[0]
  if (translation || locale !== 'en') {
    requireValue(
      translation?.locale === locale &&
        translation?.document?.vendorListVersion === gvl.vendorListVersion,
      'Missing translation for the selected locale and GVL release'
    )
  }
  const language = translation?.document ?? gvl
  const messages = Object.fromEntries(
    Object.keys(english).map((key) => [key, text(copy.messages?.[key], `localized control ${key}`)])
  )
  const copyFields = [
    'publisher',
    'intro',
    'scope',
    'consequences',
    'reopen',
    'choiceStorage',
    'specialPurposeExplanation',
  ]
  const notice = Object.fromEntries(copyFields.map((key) => [key, text(copy[key], key)]))
  const { vendors, restrictions } = applyPublisherRestrictions(
    gvl,
    disclosedVendorIds,
    publisherRestrictions
  )
  const allowed = {
    purposes: new Set(),
    specialPurposes: new Set(),
    features: new Set(),
    specialFeatures: new Set(),
    dataCategories: new Set(),
  }
  notice.vendors = vendors.map((vendor) => {
    const urls =
      vendor.urls?.find((row) => row.langId?.toLowerCase() === locale.toLowerCase()) ??
      vendor.urls?.find((row) => row.langId === 'en')
    const interests = ids(vendor.legIntPurposes, 'legitimate interests')
    const consent = ids(vendor.purposes, 'consent purposes')
    const specialPurposes = ids(vendor.specialPurposes ?? [], 'special purposes')
    const used = {
      purposes: [...consent, ...interests],
      specialPurposes,
      features: ids(vendor.features ?? [], 'features'),
      specialFeatures: ids(vendor.specialFeatures ?? [], 'special features'),
      dataCategories: ids(vendor.dataDeclaration, 'data categories'),
    }
    for (const [key, values] of Object.entries(used)) for (const id of values) allowed[key].add(id)
    const row = {
      id: vendor.id,
      name: text(vendor.name, 'vendor name'),
      policyUrl: httpsUrl(urls?.privacy),
      consent: retention(vendor, 'purposes', consent),
      interests: retention(vendor, 'purposes', interests),
      specialPurposes: retention(vendor, 'specialPurposes', specialPurposes),
      features: used.features,
      specialFeatures: used.specialFeatures,
      dataCategories: used.dataCategories,
      ...storageFor(vendor, storageDisclosures?.[vendor.id], language, {
        locale,
        messages,
        storageTypes: copy.storageTypes,
      }),
    }
    if (interests.length || specialPurposes.length) row.interestUrl = httpsUrl(urls?.legIntClaim)
    return row
  })
  for (const [key, values] of Object.entries(allowed))
    notice[key] = [...values]
      .sort((a, b) => a - b)
      .map((id) => localizedEntry(language, gvl, key, id))
  return {
    ...notice,
    messages,
    locale,
    source: 'gvl',
    featureExplanation: text(language.standardTexts?.features, 'standard feature explanation'),
    gvlVersion: gvl.vendorListVersion,
    policyVersion: gvl.tcfPolicyVersion,
    publisherRestrictions: restrictions,
  }
}
