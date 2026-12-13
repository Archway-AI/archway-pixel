const prohibitedInterest = new Set([1, 3, 4, 5, 6])

// Pure selection shared by the notice renderer and the SDK model. The GVL
// keeps its original default bases so SDK restriction encoding can validate them.
export function applyPublisherRestrictions(gvl, disclosedVendorIds, publisherRestrictions = []) {
  if (!Array.isArray(disclosedVendorIds) || !Array.isArray(publisherRestrictions)) {
    throw new TypeError('Supply a vendor allowlist and publisher restriction array')
  }
  const selected = new Map()
  for (const id of disclosedVendorIds) {
    const vendor = gvl?.vendors?.[id]
    if (
      !Number.isInteger(id) ||
      id < 1 ||
      id > 65535 ||
      !vendor ||
      vendor.id !== id ||
      vendor.deletedDate !== undefined ||
      selected.has(id)
    ) {
      throw new RangeError('Unknown, deleted or duplicate disclosed vendor')
    }
    if (vendor.legIntPurposes.some((purpose) => prohibitedInterest.has(purpose))) {
      throw new RangeError('Ineligible legitimate-interest declaration')
    }
    selected.set(id, {
      ...vendor,
      purposes: [...vendor.purposes],
      legIntPurposes: [...vendor.legIntPurposes],
    })
  }
  const pairs = new Set()
  const restrictions = []
  for (const { vendorId, purposeId, type } of publisherRestrictions) {
    const vendor = selected.get(vendorId)
    const key = `${vendorId}/${purposeId}`
    const consent = vendor?.purposes.includes(purposeId)
    const interest = vendor?.legIntPurposes.includes(purposeId)
    if (
      (!consent && !interest) ||
      !Number.isInteger(purposeId) ||
      pairs.has(key) ||
      ![0, 1, 2].includes(type) ||
      (type === 1 && (!interest || !vendor.flexiblePurposes.includes(purposeId))) ||
      (type === 2 &&
        (!consent ||
          !vendor.flexiblePurposes.includes(purposeId) ||
          prohibitedInterest.has(purposeId)))
    ) {
      throw new RangeError('Invalid or conflicting publisher purpose restriction')
    }
    pairs.add(key)
    vendor.purposes = vendor.purposes.filter((id) => id !== purposeId)
    vendor.legIntPurposes = vendor.legIntPurposes.filter((id) => id !== purposeId)
    if (type === 1) vendor.purposes.push(purposeId)
    if (type === 2) vendor.legIntPurposes.push(purposeId)
    restrictions.push(Object.freeze({ vendorId, purposeId, type }))
  }
  restrictions.sort((a, b) => a.vendorId - b.vendorId || a.purposeId - b.purposeId)
  return { vendors: [...selected.values()], restrictions: Object.freeze(restrictions) }
}
