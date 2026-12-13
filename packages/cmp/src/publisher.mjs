import { fingerprint, verifyVendorSnapshot } from './conformance/vendor-snapshot.mjs'
import { resolveAppearance } from './ui/appearance.mjs'
import { buildGvlNotice } from './ui/from-gvl.mjs'
import { createTcfPreview } from './tcf/index.mjs'

/** Build the reviewed merchant UI and protocol projection from the same offline inputs. */
export async function preparePublisher(
  {
    manifest,
    gvlBytes,
    languageBytes,
    copy,
    appearance,
    storageDisclosures,
    publisherRestrictions = [],
    publisherCountryCode,
  },
  now = Date.now()
) {
  const { gvl, language, disclosedVendorIds, evidence, reviewDue } = verifyVendorSnapshot(
    manifest,
    gvlBytes,
    languageBytes,
    now
  )
  if (manifest.locale !== copy.locale)
    throw new Error('The approved language file must match the notice locale.')
  const notice = buildGvlNotice({
    gvl,
    copy,
    disclosedVendorIds,
    publisherRestrictions,
    translation: { locale: manifest.locale, document: language },
    storageDisclosures,
  })
  const preview = await createTcfPreview({
    gvl,
    disclosedVendorIds,
    publisherRestrictions,
    consentLanguage: manifest.locale,
    publisherCountryCode,
  })
  const resolvedAppearance = resolveAppearance(appearance)
  return {
    notice,
    appearance: resolvedAppearance,
    preview,
    reviewDue,
    evidence: { ...evidence, appearanceSha256: fingerprint(JSON.stringify(resolvedAppearance)) },
  }
}
