import assert from 'node:assert/strict'
import test from 'node:test'
import { buildGvlNotice } from './from-gvl.mjs'
import { allowedChoice } from './choices.mjs'
import { exampleNotice } from './example-notice.mjs'
import { exampleGvl } from '../tcf/example-gvl.mjs'

function input() {
  const gvl = structuredClone(exampleGvl)
  const vendor = gvl.vendors[65002]
  return {
    gvl,
    copy: structuredClone(exampleNotice),
    disclosedVendorIds: [vendor.id],
    storageDisclosures: {
      [vendor.id]: {
        url: vendor.deviceStorageDisclosureUrl,
        document: {
          disclosures: [
            {
              type: 'cookie',
              identifier: 'campaign',
              purposes: [1, 7],
              domains: ['example.invalid'],
              cookieRefresh: false,
              maxAgeSeconds: 86400,
            },
          ],
        },
      },
    },
  }
}

test('offline notice keeps only selected vendor and exposes source disclosures, illustrations, terms and retention', () => {
  const cfg = input()
  cfg.gvl.vendors[65002].dataRetention = {
    stdRetention: 30,
    purposes: { 7: 14 },
    specialPurposes: { 1: 1 },
  }
  const notice = buildGvlNotice(cfg)
  assert.deepEqual(
    notice.vendors.map((v) => v.id),
    [65002]
  )
  assert.deepEqual(notice.vendors[0].consent, { 1: 30, 7: 14 })
  assert.deepEqual(notice.vendors[0].specialPurposes, { 1: 1 })
  assert.equal(notice.vendors[0].interestUrl, cfg.gvl.vendors[65002].urls[0].legIntClaim)
  assert.match(
    notice.vendors[0].storageDetails[0],
    /campaign.*1 day.*example.invalid.*Measure advertising performance/
  )
  assert.match(notice.vendors[0].storage, /30 days/)
  assert.deepEqual(notice.features[0].illustrations, cfg.gvl.features[3].illustrations)
  assert.equal(notice.featureExplanation, cfg.gvl.standardTexts.features)
  assert.equal(notice.gvlVersion, cfg.gvl.vendorListVersion)
  assert.deepEqual(
    notice.purposes.map((p) => p.id),
    [1, 7]
  )
})

test('granular consent and LI reflect the publisher restrictions used by the encoder', () => {
  const cfg = input()
  cfg.gvl.vendors[65002].flexiblePurposes = [7]
  cfg.publisherRestrictions = [
    { vendorId: 65002, purposeId: 1, type: 0 },
    { vendorId: 65002, purposeId: 7, type: 2 },
  ]
  const notice = buildGvlNotice(cfg)
  assert.deepEqual(allowedChoice(notice), {
    purposeConsents: [],
    vendorConsents: [],
    purposeLegitimateInterests: [7],
    vendorLegitimateInterests: [65002],
    specialFeatureOptins: [2],
  })
  assert.deepEqual(notice.vendors[0].interests, { 7: 14 })
  assert.deepEqual(notice.publisherRestrictions, cfg.publisherRestrictions)
})

test('translation is release-bound and preserves the selected language text and applicable examples without fallback', () => {
  const cfg = input()
  cfg.copy.locale = 'fr'
  assert.throws(() => buildGvlNotice(cfg))
  cfg.translation = { locale: 'fr', document: structuredClone(cfg.gvl) }
  cfg.translation.document.features[3].illustrations = ['Illustration locale fictive.']
  cfg.translation.document.standardTexts.features = 'Explication locale fictive.'
  cfg.gvl.vendors[65002].urls.push({
    langId: 'fr',
    privacy: 'https://example.invalid/fr/vie-privee',
    legIntClaim: 'https://example.invalid/fr/interet',
  })
  const notice = buildGvlNotice(cfg)
  assert.deepEqual(notice.features[0].illustrations, ['Illustration locale fictive.'])
  assert.equal(notice.featureExplanation, 'Explication locale fictive.')
  assert.equal(notice.vendors[0].policyUrl, 'https://example.invalid/fr/vie-privee')
  cfg.translation.document.vendorListVersion--
  assert.throws(() => buildGvlNotice(cfg))
})

test('incomplete or incompatible vendor declarations and texts never produce a notice', () => {
  for (const mutate of [
    (cfg) => delete cfg.gvl.standardTexts,
    (cfg) => {
      cfg.gvl.features[3].illustrations = []
    },
    (cfg) => {
      cfg.gvl.vendors[65002].deletedDate = '2026-01-01T00:00:00Z'
    },
    (cfg) => delete cfg.gvl.vendors[65002].dataRetention.specialPurposes[1],
    (cfg) => delete cfg.gvl.vendors[65002].urls[0].legIntClaim,
    (cfg) => {
      cfg.gvl.vendors[65002].urls[0].privacy = 'javascript:alert(1)'
    },
    (cfg) => delete cfg.storageDisclosures[65002],
    (cfg) => {
      cfg.storageDisclosures[65002].url = 'https://wrong.example.invalid'
    },
    (cfg) => {
      cfg.storageDisclosures[65002].document.disclosures = []
    },
    (cfg) => {
      cfg.storageDisclosures[65002].document.disclosures[0].cookieRefresh = true
    },
    (cfg) => {
      cfg.storageDisclosures[65002].document.disclosures[0].maxAgeSeconds = 4000000
    },
  ]) {
    const cfg = input()
    mutate(cfg)
    assert.throws(() => buildGvlNotice(cfg))
  }
})
