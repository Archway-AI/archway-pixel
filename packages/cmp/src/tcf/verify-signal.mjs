import { TCString } from '@iabtechlabtcf/core'
import { choicesFromModel, prepareDisclosure, vectorFields } from './model.mjs'
import { validationInstallation } from './validation-installation.mjs'

function matchesVectors(model, expected) {
  const actual = choicesFromModel(model)
  const target = choicesFromModel(expected)
  return (
    vectorFields.every(
      (field) => JSON.stringify(actual[field]) === JSON.stringify(target[field])
    ) &&
    JSON.stringify([...model.vendorsDisclosed.values()].sort((a, b) => a - b)) ===
      JSON.stringify([...expected.vendorsDisclosed.values()].sort((a, b) => a - b)) &&
    JSON.stringify(restrictionsOf(model)) === JSON.stringify(restrictionsOf(expected))
  )
}

function restrictionsOf(model) {
  const rules = model.publisherRestrictions
  return rules
    .getVendors()
    .sort((a, b) => a - b)
    .map((id) => [
      id,
      rules
        .getRestrictions(id)
        .map((rule) => rule.hash)
        .sort(),
    ])
}

export function verifyEnrolledSignal(signal, expected, install) {
  // This installation issues exactly the core and mandatory disclosed-vendors segments.
  if (typeof signal !== 'string' || !/^C[A-Za-z0-9_-]+\.[I-P][A-Za-z0-9_-]+$/.test(signal)) {
    throw new Error('Unexpected validation signal format')
  }
  verifyDecodedSignal(TCString.decode(signal), expected, install)
}

export function verifyDecodedSignal(decoded, expected, install, now = Date.now()) {
  const created = decoded.created instanceof Date ? decoded.created.getTime() : NaN
  const updated = decoded.lastUpdated instanceof Date ? decoded.lastUpdated.getTime() : NaN
  if (
    !Number.isSafeInteger(created) ||
    created <= 0 ||
    created !== updated ||
    created % 86_400_000 !== 0 ||
    created > now ||
    decoded.version !== 2 ||
    decoded.consentScreen !== expected.consentScreen ||
    decoded.purposeOneTreatment !== expected.purposeOneTreatment ||
    // The SDK names the UseNonStandardStacks wire bit useNonStandardTexts.
    decoded.useNonStandardTexts !== expected.useNonStandardTexts ||
    !decoded.isServiceSpecific ||
    decoded.cmpId !== install.cmpId ||
    decoded.cmpVersion !== install.cmpVersion ||
    decoded.vendorListVersion !== expected.vendorListVersion ||
    decoded.policyVersion !== expected.policyVersion ||
    decoded.consentLanguage !== expected.consentLanguage ||
    decoded.publisherCountryCode !== expected.publisherCountryCode ||
    !matchesVectors(decoded, expected)
  ) {
    throw new Error('Stored signal differs from the attested receipt')
  }
}

// Server-side verifier for the independently configured validation installation.
export async function createEnrolledReceiptVerifier() {
  const install = validationInstallation
  if (!install) throw new Error('IAB web validation enrollment is required')
  const disclosure = await prepareDisclosure(install)
  return (candidate) => {
    if (candidate.noticeId !== install.noticeId) throw new Error('Unexpected disclosure')
    verifyEnrolledSignal(candidate.tcString, disclosure.modelFor(candidate.choices), install)
  }
}
