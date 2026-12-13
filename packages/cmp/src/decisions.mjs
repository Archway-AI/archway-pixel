/** @typedef {{ vendorId: number, purposeIds: readonly number[], specialFeatureIds?: readonly number[], saleOrShare: boolean }} Destination */
/** @typedef {{purposeConsents: readonly number[], vendorConsents: readonly number[], specialFeatureOptins: readonly number[]}} Selection */
/** @typedef {{tenant: string, receiptId: string, expiresAt: number, permissions: Record<string, boolean>}} Decision */

/**
 * Only explicit consent is admissible for these optional destinations.
 * The merchant must disclose the vendor and every purpose for the operation.
 * @param {Record<string, Destination>} rules
 * @param {readonly {id:number, consent:Record<string,number>, specialFeatures:readonly number[]}[]} vendors Effective declarations after publisher restrictions.
 * @param {Selection | null} choice
 * @param {boolean} gpc
 */
export function permissionsFor(rules, vendors, choice, gpc) {
  return Object.fromEntries(
    Object.entries(rules).map(([name, rule]) => {
      const vendor = vendors.find((item) => item.id === rule.vendorId)
      const allowed = Boolean(
        vendor &&
          choice &&
          choice.vendorConsents.includes(rule.vendorId) &&
          rule.purposeIds.length > 0 &&
          rule.purposeIds.every(
            (id) => Object.hasOwn(vendor.consent, id) && choice.purposeConsents.includes(id)
          ) &&
          (rule.specialFeatureIds ?? []).every(
            (id) => vendor.specialFeatures.includes(id) && choice.specialFeatureOptins.includes(id)
          ) &&
          typeof rule.saleOrShare === 'boolean' &&
          !(rule.saleOrShare && gpc)
      )
      return [name, allowed]
    })
  )
}

/**
 * Capture the current decision at the time of the event. A consumer must
 * recheck at dispatch, including each retry or server-side fan-out.
 * @param {Decision | null} decision
 * @param {string} destination
 * @param {number} [now]
 */
export function capture(decision, destination, now = Date.now()) {
  if (
    !decision ||
    !decision.receiptId ||
    !(now < decision.expiresAt) ||
    !Object.hasOwn(decision.permissions, destination) ||
    decision.permissions[destination] !== true
  )
    return null
  return Object.freeze({ tenant: decision.tenant, receiptId: decision.receiptId, destination })
}

/**
 * @param {ReturnType<typeof capture>} claim
 * @param {Decision | null} current
 * @param {string} destination
 * @param {number} [now]
 */
export function mayDispatch(claim, current, destination, now = Date.now()) {
  const active = capture(current, destination, now)
  return Boolean(
    active &&
      claim &&
      active.tenant === claim.tenant &&
      active.receiptId === claim.receiptId &&
      active.destination === claim.destination
  )
}
