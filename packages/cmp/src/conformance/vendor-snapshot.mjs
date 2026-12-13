import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

export function fingerprint(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * The publisher supplies an approved manifest and the exact GVL and language
 * bytes from its review. These hashes detect later substitutions, and do not
 * prove provenance; verify the official source before approving the manifest.
 */
export function verifyVendorSnapshot(manifest, gvlBytes, localeBytes, now = Date.now()) {
  const verifiedAt = Date.parse(manifest.verifiedAt)
  const reviewDue = Date.parse(manifest.reviewDue)
  if (
    !Number.isFinite(verifiedAt) ||
    !Number.isFinite(reviewDue) ||
    verifiedAt > now ||
    now >= reviewDue ||
    reviewDue > verifiedAt + 7 * 86_400_000
  )
    throw new Error('Vendor snapshot needs review.')
  if (
    fingerprint(gvlBytes) !== manifest.gvlSha256 ||
    fingerprint(localeBytes) !== manifest.localeSha256
  )
    throw new Error('Vendor or language file differs from the approved bytes.')
  const gvl = JSON.parse(gvlBytes.toString())
  const language = JSON.parse(localeBytes.toString())
  if (
    gvl.gvlSpecificationVersion !== 3 ||
    gvl.tcfPolicyVersion !== 5 ||
    !Number.isInteger(gvl.vendorListVersion) ||
    gvl.vendorListVersion !== manifest.vendorListVersion
  )
    throw new Error('Unexpected GVL specification, policy or list version.')
  const lag = manifest.latestPublishedVendorListVersion - gvl.vendorListVersion
  if (!Number.isSafeInteger(manifest.latestPublishedVendorListVersion) || (lag !== 0 && lag !== 1))
    throw new Error('Review the current or immediately preceding published GVL.')
  if (
    !Array.isArray(manifest.vendorIds) ||
    !manifest.vendorIds.length ||
    new Set(manifest.vendorIds).size !== manifest.vendorIds.length
  )
    throw new Error("Supply the publisher's reviewed set of disclosed vendors.")
  for (const id of manifest.vendorIds) {
    const vendor = gvl.vendors?.[id]
    if (!Number.isSafeInteger(id) || id < 1 || vendor?.id !== id || vendor.deletedDate)
      throw new Error('A selected vendor is absent or retired: ' + id)
  }
  return {
    gvl,
    language,
    disclosedVendorIds: [...manifest.vendorIds],
    reviewDue,
    evidence: {
      gvlSha256: manifest.gvlSha256,
      localeSha256: manifest.localeSha256,
      vendorListVersion: gvl.vendorListVersion,
      verifiedAt: manifest.verifiedAt,
      reviewDue: manifest.reviewDue,
    },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2)
  if (files.length !== 3)
    throw new Error('Usage: node vendor-snapshot.mjs MANIFEST.json GVL.json LANGUAGE.json')
  const [manifest, gvl, locale] = await Promise.all(files.map((file) => readFile(file)))
  // eslint-disable-next-line no-console -- ported from #395: CLI output / listener failure report
  console.log(
    JSON.stringify(
      verifyVendorSnapshot(JSON.parse(manifest.toString()), gvl, locale).evidence,
      null,
      2
    )
  )
}
