const keys = [
  'purposeConsents',
  'vendorConsents',
  'purposeLegitimateInterests',
  'vendorLegitimateInterests',
  'specialFeatureOptins',
]

export function emptyChoice() {
  return Object.fromEntries(keys.map((key) => [key, []]))
}

// Only declared, disclosed vendor activities are selectable. These are local preference IDs.
export function allowedChoice(notice) {
  const { vendors } = notice
  const declared = (definition, basis) =>
    notice[definition]
      .filter((item) => vendors.some((vendor) => Object.hasOwn(vendor[basis], item.id)))
      .map((item) => item.id)
  const participating = (basis) =>
    vendors.filter((vendor) => Object.keys(vendor[basis]).length).map((vendor) => vendor.id)
  const all = {
    purposeConsents: declared('purposes', 'consent'),
    vendorConsents: participating('consent'),
    purposeLegitimateInterests: declared('purposes', 'interests'),
    vendorLegitimateInterests: participating('interests'),
    specialFeatureOptins: notice.specialFeatures
      .filter((item) => vendors.some((vendor) => vendor.specialFeatures.includes(item.id)))
      .map((item) => item.id),
  }
  return Object.fromEntries(
    Object.entries(all).map(([key, ids]) => [key, [...new Set(ids)].sort((a, b) => a - b)])
  )
}

export function isValidChoice(notice, choice) {
  if (
    !choice ||
    typeof choice !== 'object' ||
    Array.isArray(choice) ||
    Object.keys(choice).length !== keys.length
  )
    return false
  const allowed = allowedChoice(notice)
  return keys.every((key) => {
    if (!Object.hasOwn(choice, key) || !Array.isArray(choice[key])) return false
    const ids = Array.from(choice[key])
    return ids.every(
      (id, i) =>
        Number.isSafeInteger(id) && allowed[key].includes(id) && (i === 0 || ids[i - 1] < id)
    )
  })
}
