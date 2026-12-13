import { Segment, TCString } from '@iabtechlabtcf/core'
import { choicesFromModel, prepareDisclosure } from './model.mjs'
import { installValidationStub } from './bootstrap.mjs'
import { verifyEnrolledSignal } from './verify-signal.mjs'
import { openReceiptHost } from './receipt-host.mjs'

// The transport seam lets tests exercise transitions without a CMP ID or a valid TC String.
export function createValidationLifecycle(disclosure, transport) {
  let showing = false
  let saved
  return Object.freeze({
    // Only the host can attest scope, currency and receipt integrity. The transport
    // additionally checks the stored wire value against the attested decision.
    restore(receipt) {
      if (showing || saved !== undefined) throw new Error('Restore only before first display')
      const model = disclosure.modelFor(receipt.choices)
      transport.verify(receipt.tcString, model)
      saved = receipt.tcString
      transport.publish(saved, false)
    },
    // Call only after the notice actually renders the required transparency.
    show() {
      if (showing) return
      const signal = saved ?? transport.issue(disclosure.modelFor(disclosure.initialDisclosure))
      showing = true
      transport.publish(signal, true)
    },
    suspend() {
      transport.suspend?.()
    },
    prepare(choices) {
      if (!showing) throw new Error('Render the notice before confirming choices')
      const model = disclosure.modelFor(choices)
      return Object.freeze({ choices: choicesFromModel(model), tcString: transport.issue(model) })
    },
    // Only the receipt host can release a committed, verified decision.
    confirm(receipt) {
      if (!showing) throw new Error('Render the notice before confirming choices')
      transport.verify(receipt.tcString, disclosure.modelFor(receipt.choices))
      saved = receipt.tcString
      showing = false
      transport.publish(saved, false)
    },
  })
}

// Candidate entry point for an enrolled validation environment.
// Returning-visitor restoration requires a receipt verified by the host for this installation.
// The private demo does not import this module. The stub is installed synchronously
// before the first await, and queued calls are inherited by the official CmpApi.
export async function startValidationInstallation(receiptService) {
  const { install, bridge } = installValidationStub()
  const [disclosure, { CmpApi }] = await Promise.all([
    prepareDisclosure(install),
    import('@iabtechlabtcf/cmpapi'),
  ])
  const api = new CmpApi(install.cmpId, install.cmpVersion, true)
  const sdkDispatch = window.__tcfapi
  window.__tcfapi = bridge.dispatch
  bridge.attach(sdkDispatch)
  const lifecycle = createValidationLifecycle(disclosure, {
    issue(model) {
      model.cmpId = install.cmpId
      model.cmpVersion = install.cmpVersion
      return TCString.encode(model, { segments: [Segment.CORE, Segment.VENDORS_DISCLOSED] })
    },
    verify: (signal, expected) => verifyEnrolledSignal(signal, expected, install),
    suspend: () => bridge.suspend(),
    publish(signal, visible) {
      bridge.allowUpdate()
      try {
        api.update(signal, visible)
        bridge.observeFirstUpdate()
      } catch (error) {
        bridge.suspend()
        throw error
      }
    },
  })
  return openReceiptHost(lifecycle, receiptService, install.noticeId)
}
