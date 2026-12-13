import test from 'node:test'
import assert from 'node:assert/strict'
import { fingerprint, verifyVendorSnapshot } from './vendor-snapshot.mjs'
import { exampleGvl } from '../tcf/example-gvl.mjs'
test('an approved publisher snapshot has bounded review dates and exact source bytes', () => {
  const gvl = Buffer.from(JSON.stringify(exampleGvl))
  const locale = Buffer.from('{"locale":"en"}')
  const manifest = {
    verifiedAt: '2026-11-01T00:00:00Z',
    reviewDue: '2026-11-08T00:00:00Z',
    gvlSha256: fingerprint(gvl),
    localeSha256: fingerprint(locale),
    vendorIds: [65002],
    vendorListVersion: 4000,
    latestPublishedVendorListVersion: 4000,
  }
  const now = Date.parse('2026-11-02T00:00:00Z')
  assert.deepEqual(verifyVendorSnapshot(manifest, gvl, locale, now).disclosedVendorIds, [65002])
  assert.throws(
    () => verifyVendorSnapshot(manifest, gvl, locale, Date.parse(manifest.reviewDue)),
    /needs review/
  )
  assert.throws(() => verifyVendorSnapshot(manifest, gvl, Buffer.from('{}'), now), /approved bytes/)
  assert.throws(
    () =>
      verifyVendorSnapshot(
        { ...manifest, latestPublishedVendorListVersion: 4002 },
        gvl,
        locale,
        now
      ),
    /immediately preceding/
  )
  assert.throws(
    () =>
      verifyVendorSnapshot({ ...manifest, reviewDue: '2026-11-12T00:00:00Z' }, gvl, locale, now),
    /needs review/
  )
  const changed = structuredClone(exampleGvl)
  changed.vendors[65002].deletedDate = '2026-11-01T00:00:00Z'
  const changedBytes = Buffer.from(JSON.stringify(changed))
  assert.throws(
    () =>
      verifyVendorSnapshot(
        { ...manifest, gvlSha256: fingerprint(changedBytes) },
        changedBytes,
        locale,
        now
      ),
    /retired/
  )
})
