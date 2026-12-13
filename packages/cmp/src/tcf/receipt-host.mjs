import { vectorFields } from './model.mjs'

function sameChoice(left, right) {
  return (
    left &&
    right &&
    Object.keys(left).length === vectorFields.length &&
    Object.keys(right).length === vectorFields.length &&
    vectorFields.every(
      (field) =>
        Object.hasOwn(left, field) &&
        Object.hasOwn(right, field) &&
        JSON.stringify(left[field]) === JSON.stringify(right[field])
    )
  )
}

// The receipt service authenticates the subject and tenant on every call. Expose
// this controller to the notice only. Vendors can access the read-only CMP API.
export async function openReceiptHost(lifecycle, { read, commit }, noticeId, now = Date.now) {
  if (
    typeof noticeId !== 'string' ||
    !noticeId ||
    typeof read !== 'function' ||
    typeof commit !== 'function'
  )
    throw new Error('An installation-bound notice and authenticated receipt service are required')
  let retired = false
  let writing = false
  let pending
  let expiryTimer
  function checked(head) {
    if (
      !head ||
      !(head.revision === null || (typeof head.revision === 'string' && head.revision)) ||
      !Object.hasOwn(head, 'receipt')
    )
      throw new Error('Invalid receipt service response')
    const receipt = head.receipt
    if (
      receipt !== null &&
      (!receipt ||
        !head.revision ||
        receipt.revision !== head.revision ||
        receipt.noticeId !== noticeId ||
        !Number.isSafeInteger(receipt.expiresAt) ||
        receipt.expiresAt <= now())
    ) {
      throw new Error('The receipt is stale or belongs to a different notice')
    }
    return head
  }
  let head = checked(await read())
  function retire() {
    retired = true
    clearTimeout(expiryTimer)
    lifecycle.suspend()
  }
  function watchExpiry() {
    clearTimeout(expiryTimer)
    if (!head.receipt || retired) return
    const remaining = head.receipt.expiresAt - now()
    if (remaining <= 0) return retire()
    // setTimeout accepts at most a signed 32-bit delay; consent can last longer.
    expiryTimer = setTimeout(watchExpiry, Math.min(remaining, 2_147_483_647))
    expiryTimer.unref?.()
  }
  if (head.receipt) {
    lifecycle.restore(head.receipt)
    watchExpiry()
  }
  return Object.freeze({
    needsNotice: () => !head.receipt || head.receipt.expiresAt <= now(),
    show() {
      if (head.receipt && head.receipt.expiresAt <= now()) retire()
      if (retired) throw new Error('Consent installation retired')
      lifecycle.show()
    },
    async save(choices) {
      if (head.receipt && head.receipt.expiresAt <= now()) retire()
      if (retired || writing) throw new Error('An active, idle consent installation is required')
      // Keep the exact request and issuance time on an ambiguous transport retry.
      if (!pending || !sameChoice(choices, pending.choices)) {
        const candidate = lifecycle.prepare(choices)
        pending = Object.freeze({
          ...candidate,
          noticeId,
          expectedRevision: head.revision,
          requestId: crypto.randomUUID(),
        })
      }
      writing = true
      try {
        lifecycle.suspend()
        const ack = checked(await commit(pending))
        if (
          !ack.receipt ||
          ack.revision === pending.expectedRevision ||
          ack.receipt.requestId !== pending.requestId ||
          ack.receipt.tcString !== pending.tcString ||
          !sameChoice(ack.receipt.choices, pending.choices)
        ) {
          throw new Error('The receipt service did not acknowledge the proposed choice')
        }
        // A delayed acknowledgement may predate a newer decision by another tab.
        // Read the authoritative head again before releasing this choice to vendors.
        const current = checked(await read())
        if (
          retired ||
          !current.receipt ||
          current.revision !== ack.revision ||
          current.receipt.requestId !== pending.requestId ||
          current.receipt.tcString !== pending.tcString ||
          !sameChoice(current.receipt.choices, pending.choices)
        ) {
          throw new Error('Consent changed while saving. Reload before confirming again.')
        }
        lifecycle.confirm(current.receipt)
        head = current
        watchExpiry()
        pending = undefined
        return current.receipt
      } finally {
        writing = false
      }
    },
    retire,
  })
}
