import { exampleNotice } from '../ui/example-notice.mjs'

// The workshop's own declarations. This object is never a source for a live vendor list.
const byId = (items) => Object.fromEntries(items.map((item) => [item.id, item]))
const ids = (map) => Object.keys(map).map(Number)

export const exampleGvl = {
  gvlSpecificationVersion: 3,
  tcfPolicyVersion: 5,
  vendorListVersion: 4000,
  lastUpdated: '2026-11-28T00:00:00Z',
  purposes: byId(exampleNotice.purposes),
  specialPurposes: byId(exampleNotice.specialPurposes),
  features: byId(exampleNotice.features),
  specialFeatures: byId(exampleNotice.specialFeatures),
  standardTexts: { features: exampleNotice.featureExplanation },
  dataCategories: byId(exampleNotice.dataCategories),
  stacks: {},
  vendors: byId(
    exampleNotice.vendors.map((vendor) => {
      const base = `https://vendor-${vendor.id}.example.invalid`
      return {
        id: vendor.id,
        name: vendor.name,
        purposes: ids(vendor.consent),
        legIntPurposes: ids(vendor.interests),
        flexiblePurposes: [],
        specialPurposes: ids(vendor.specialPurposes),
        features: vendor.features,
        specialFeatures: vendor.specialFeatures,
        dataDeclaration: vendor.dataCategories,
        dataRetention: {
          purposes: { ...vendor.consent, ...vendor.interests },
          specialPurposes: vendor.specialPurposes,
        },
        urls: [
          {
            langId: 'en',
            privacy: `${base}/privacy`,
            ...(ids(vendor.interests).length || ids(vendor.specialPurposes).length
              ? { legIntClaim: `${base}/interests` }
              : {}),
          },
        ],
        usesCookies: true,
        cookieMaxAgeSeconds: 30 * 24 * 60 * 60,
        cookieRefresh: false,
        usesNonCookieAccess: vendor.specialFeatures.includes(2),
        deviceStorageDisclosureUrl: `${base}/storage.json`,
      }
    })
  ),
}
