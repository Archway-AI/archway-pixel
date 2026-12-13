import { GVL, PurposeRestriction, TCModel } from '@iabtechlabtcf/core'
import { applyPublisherRestrictions } from './publisher.mjs'

export const vectorFields = Object.freeze([
  'purposeConsents',
  'purposeLegitimateInterests',
  'vendorConsents',
  'vendorLegitimateInterests',
  'specialFeatureOptins',
])

function selectIds(input, allowed, field) {
  if (!Array.isArray(input)) throw new TypeError(`${field} requires an array of IDs`)
  const seen = new Set()
  for (const id of input) {
    if (!Number.isInteger(id) || !allowed.has(id) || seen.has(id)) {
      throw new RangeError(`Unknown, duplicate or unavailable ID in ${field}: ${id}`)
    }
    seen.add(id)
  }
  return Object.freeze([...seen].sort((a, b) => a - b))
}

export async function prepareDisclosure({
  gvl,
  disclosedVendorIds,
  publisherRestrictions,
  publisherCountryCode,
  consentLanguage,
}) {
  // Only an in-memory document may reach the SDK. A URL or version number would initiate a fetch.
  if (
    !gvl ||
    typeof gvl !== 'object' ||
    !gvl.vendors ||
    gvl.gvlSpecificationVersion !== 3 ||
    gvl.tcfPolicyVersion !== 5 ||
    !Number.isInteger(gvl.vendorListVersion) ||
    gvl.vendorListVersion < 1 ||
    gvl.vendorListVersion > 4095
  ) {
    throw new TypeError('Supply a versioned GVL v3 document for TCF policy version 5')
  }
  if (
    typeof consentLanguage !== 'string' ||
    !GVL.consentLanguages.has(consentLanguage.toUpperCase()) ||
    typeof publisherCountryCode !== 'string' ||
    !/^[a-z]{2}$/i.test(publisherCountryCode)
  ) {
    throw new RangeError('Supply the GVL disclosure language and publisher country')
  }
  // The caller owns the source document and may refresh it during a visit. Pin this instance.
  const list = new GVL(structuredClone(gvl), { language: consentLanguage.toUpperCase() })
  await list.readyPromise
  const { vendors, restrictions } = applyPublisherRestrictions(
    list,
    disclosedVendorIds,
    publisherRestrictions
  )
  const vendorIds = Object.freeze(vendors.map((v) => v.id).sort((a, b) => a - b))
  const purposeConsents = new Set(vendors.flatMap((v) => v.purposes))
  const purposeInterests = new Set(vendors.flatMap((v) => v.legIntPurposes))
  const allowed = {
    purposeConsents,
    purposeLegitimateInterests: purposeInterests,
    vendorConsents: new Set(vendors.filter((v) => v.purposes.length).map((v) => v.id)),
    vendorLegitimateInterests: new Set(
      vendors.filter((v) => v.legIntPurposes.length).map((v) => v.id)
    ),
    specialFeatureOptins: new Set(vendors.flatMap((v) => v.specialFeatures)),
  }
  const metadata = Object.freeze({
    vendorListVersion: list.vendorListVersion,
    policyVersion: list.tcfPolicyVersion,
    disclosureLocale: list.language,
    consentLanguage: list.language.slice(0, 2).toUpperCase(),
    publisherCountryCode: publisherCountryCode.toUpperCase(),
    disclosedVendorIds: vendorIds,
    publisherRestrictions: restrictions,
  })
  function modelFor(choices) {
    if (
      !choices ||
      typeof choices !== 'object' ||
      Object.keys(choices).length !== vectorFields.length ||
      !vectorFields.every((key) => Object.hasOwn(choices, key))
    ) {
      throw new TypeError('Supply all five TCF choice vectors on each decision')
    }
    const model = new TCModel(list)
    model.isServiceSpecific = true
    model.publisherCountryCode = metadata.publisherCountryCode
    model.consentLanguage = metadata.consentLanguage
    model.vendorsDisclosed.set(vendorIds)
    for (const { vendorId, purposeId, type } of restrictions) {
      model.publisherRestrictions.add(vendorId, new PurposeRestriction(purposeId, type))
    }
    for (const key of vectorFields) model[key].set(selectIds(choices[key], allowed[key], key))
    return model
  }
  // A registered CMP may signal established LI only after the applicable
  // transparency was actually rendered. This never authorizes Archway dispatch.
  const initialDisclosure = Object.freeze({
    purposeConsents: [],
    purposeLegitimateInterests: [...allowed.purposeLegitimateInterests],
    vendorConsents: [],
    vendorLegitimateInterests: [...allowed.vendorLegitimateInterests],
    specialFeatureOptins: [],
  })
  return { metadata, modelFor, initialDisclosure }
}

export function choicesFromModel(model) {
  return Object.freeze(
    Object.fromEntries(
      vectorFields.map((key) => [
        key,
        Object.freeze([...model[key].values()].sort((a, b) => a - b)),
      ])
    )
  )
}
