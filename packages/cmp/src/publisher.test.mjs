import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { preparePublisher } from './publisher.mjs'
import { fingerprint } from './conformance/vendor-snapshot.mjs'
import { allowedChoice } from './ui/choices.mjs'
import { exampleNotice } from './ui/example-notice.mjs'
import { exampleGvl } from './tcf/example-gvl.mjs'
test('one approved artifact set drives both rendered and encodable choices', async () => {
  const bytes = Buffer.from(JSON.stringify(exampleGvl))
  const manifest = {
    vendorIds: [65001],
    vendorListVersion: 4000,
    latestPublishedVendorListVersion: 4000,
    verifiedAt: '2026-11-25T00:00:00Z',
    reviewDue: '2026-12-01T00:00:00Z',
    locale: 'en',
    gvlSha256: fingerprint(bytes),
    localeSha256: fingerprint(bytes),
  }
  const options = {
    manifest,
    appearance: { firstVisitLayout: 'drawer', accent: '#374ABC', brandName: 'Storefront' },
    gvlBytes: bytes,
    languageBytes: bytes,
    copy: exampleNotice,
    publisherCountryCode: 'US',
    publisherRestrictions: [{ vendorId: 65001, purposeId: 8, type: 0 }],
    storageDisclosures: {
      65001: {
        url: exampleGvl.vendors[65001].deviceStorageDisclosureUrl,
        document: {
          disclosures: [
            {
              type: 'cookie',
              identifier: 'fictional',
              purposes: [1],
              cookieRefresh: false,
              maxAgeSeconds: 3600,
            },
          ],
        },
      },
    },
  }
  const now = Date.parse('2026-11-28T00:00:00Z')
  const { notice, appearance, preview, reviewDue, evidence } = await preparePublisher(options, now)
  assert.equal(appearance.firstVisitLayout, 'drawer')
  assert.equal(appearance.accent, '#374abc')
  assert.equal(appearance.brandName, 'Storefront')
  assert.equal(evidence.appearanceSha256, fingerprint(JSON.stringify(appearance)))
  const equivalent = await preparePublisher(
    {
      ...options,
      appearance: { ...options.appearance, accent: '#374abc', logoDataUrl: '/tracking.png' },
    },
    now
  )
  assert.equal(equivalent.evidence.appearanceSha256, evidence.appearanceSha256)
  const logoBytes = readFileSync(new URL('./ui/fixtures/logo.png', import.meta.url))
  const logoDataUrl = 'data:image/png;base64,' + logoBytes.toString('base64')
  const alternate = await preparePublisher(
    {
      ...options,
      appearance: { ...options.appearance, logoDataUrl },
    },
    now
  )
  assert.equal(alternate.appearance.logoDataUrl, logoDataUrl)
  assert.equal(
    alternate.evidence.appearanceSha256,
    fingerprint(JSON.stringify(alternate.appearance))
  )
  assert.notEqual(alternate.evidence.appearanceSha256, evidence.appearanceSha256)
  assert.equal(notice.publisher, exampleNotice.publisher)
  assert.deepEqual(
    notice.vendors.map((v) => v.id),
    [65001]
  )
  const choice = allowedChoice(notice)
  assert.deepEqual(choice.purposeConsents, [1])
  preview.show()
  assert.deepEqual(preview.save(choice).choices, choice)
  await assert.rejects(
    preparePublisher({ ...options, manifest: { ...manifest, locale: 'fr' } }, now),
    /locale/
  )
  await assert.rejects(preparePublisher(options, reviewDue), /review/)
})
