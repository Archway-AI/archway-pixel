import { createHash } from 'node:crypto'
import { exampleGvl } from '../tcf/example-gvl.mjs'
import { buildGvlNotice } from '../ui/from-gvl.mjs'
import { exampleNotice } from '../ui/example-notice.mjs'
import { selectRegionalPolicy } from '../regions.mjs'
import { fingerprint } from '../conformance/vendor-snapshot.mjs'
import { resolveAppearance } from '../ui/appearance.mjs'
import { retentionDays } from './ledger.mjs'

// Test fixture for the receipt ledger: two fictional stores built from the example GVL.
// Ported from #395's demo/config.mjs without its storefront copy, branding or measurement profile.
const storefronts = new Map([
  ['example-store', { publisher: 'Example Store', appearance: { brandName: 'Example Store' } }],
  [
    'second-store',
    {
      publisher: 'Second Store',
      appearance: { brandName: 'Second Store', firstVisitLayout: 'drawer', accent: '#5b3468' },
    },
  ],
])
const fixtureRules = {
  analytics: { vendorId: 65001, purposeIds: [1, 8], saleOrShare: false },
  advertising: { vendorId: 65002, purposeIds: [1, 7], saleOrShare: true },
}

function tcfFixture(publisher) {
  const vendors = Object.values(exampleGvl.vendors)
  const storageDisclosures = Object.fromEntries(
    vendors.map((vendor) => [
      vendor.id,
      {
        url: vendor.deviceStorageDisclosureUrl,
        document: {
          disclosures: [
            {
              type: 'cookie',
              identifier: 'example_pref',
              purposes: vendor.purposes,
              maxAgeSeconds: 86400,
              cookieRefresh: false,
              domains: ['example.invalid'],
            },
          ],
        },
      },
    ])
  )
  const notice = buildGvlNotice({
    gvl: exampleGvl,
    copy: { ...exampleNotice, publisher: publisher + ' (local example)' },
    disclosedVendorIds: vendors.map((v) => v.id),
    storageDisclosures,
  })
  notice.source = 'fixture'
  return { rules: fixtureRules, notice }
}

function buildProfile(tenant, { id, version, experience, locale }) {
  const policy = Object.freeze({ id, version, experience, locale })
  const store = storefronts.get(tenant)
  const appearance = resolveAppearance(store.appearance)
  const { notice, rules } = tcfFixture(store.publisher)
  notice.policy = policy
  const document = {
    tenant,
    appearance,
    appearanceSha256: fingerprint(JSON.stringify(appearance)),
    publisherCountryCode: 'US',
    locale: notice.locale,
    policy,
    retentionDays,
    rules,
    notice,
  }
  const snapshot = JSON.stringify(document)
  return {
    tenant,
    policy,
    rules,
    notice: document.notice,
    appearance,
    snapshot,
    noticeId: createHash('sha256').update(snapshot).digest('hex'),
  }
}

const profiles = new Map([...storefronts.keys()].map((tenant) => [tenant, new WeakMap()]))
export function profile(tenant, policy = selectRegionalPolicy()) {
  const cache = profiles.get(tenant)
  if (!cache) return null
  if (!cache.has(policy)) cache.set(policy, buildProfile(tenant, policy))
  return cache.get(policy)
}
