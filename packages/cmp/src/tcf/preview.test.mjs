import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CmpApi } from '@iabtechlabtcf/cmpapi'
import { Segment, SegmentEncoder, TCModel } from '@iabtechlabtcf/core'
import { createTcfPreview } from './index.mjs'
import { exampleGvl } from './example-gvl.mjs'
import { choicesFromModel, prepareDisclosure } from './model.mjs'
import { createValidationLifecycle, startValidationInstallation } from './validation.mjs'
import { allowedChoice, emptyChoice } from '../ui/choices.mjs'
import { exampleNotice } from '../ui/example-notice.mjs'
import { handleFrameCall } from './frame-bridge.mjs'
import { createLoadingInterface } from './listeners.mjs'

function options(override = {}) {
  return {
    gvl: structuredClone(exampleGvl),
    disclosedVendorIds: [65002, 65001],
    publisherCountryCode: 'US',
    consentLanguage: 'en',
    ...override,
  }
}
const granular = {
  purposeConsents: [1, 8],
  purposeLegitimateInterests: [],
  vendorConsents: [65001],
  vendorLegitimateInterests: [],
  specialFeatureOptins: [],
}

test('private preview distinguishes unknown, transparency, choice and withdrawal', async () => {
  const p = await createTcfPreview(options())
  const events = []
  const id = p.addListener((state, listenerId) => events.push([state, listenerId]))
  assert.equal(p.read().state, 'unknown')
  assert.equal(p.read().choices, null)
  assert.throws(() => p.save(granular), /Open/)
  assert.equal(p.show().choices, null)
  p.show()
  assert.deepEqual(p.save(granular).choices, granular)
  assert.deepEqual(p.show().choices, granular)
  const result = p.save(emptyChoice())
  assert.deepEqual(result.choices, emptyChoice())
  assert.equal(result.vendorListVersion, exampleGvl.vendorListVersion)
  assert.equal(result.policyVersion, 5)
  assert.equal(result.consentLanguage, 'EN')
  assert.deepEqual(result.disclosedVendorIds, [65001, 65002])
  assert.deepEqual(
    events.map(([s]) => s.state),
    ['unknown', 'showing', 'decided', 'showing', 'decided']
  )
  assert.ok(events.every(([, eventId]) => eventId === id))
  assert.equal(p.removeListener(id), true)
  assert.equal(p.removeListener(id), false)
  p.show()
  assert.equal(events.length, 5)
  assert.equal('tcString' in result, false)
  assert.equal('cmpId' in result, false)
  assert.throws(() => result.disclosedVendorIds.push(1))
  assert.throws(() => result.choices.purposeConsents.push(1))
})

test('disclosure is pinned; choices outside the displayed list and partial updates fail atomically', async () => {
  const source = options({ disclosedVendorIds: [65001] })
  const p = await createTcfPreview(source)
  source.gvl.vendors[65001].purposes.length = 0
  source.gvl.vendorListVersion++
  source.disclosedVendorIds.push(65002)
  p.show()
  for (const change of [
    { ...granular, purposeConsents: [3] },
    { ...granular, purposeConsents: [1, 1] },
    { ...granular, vendorConsents: [65002] },
    { ...granular, specialFeatureOptins: [2] },
    { ...granular, purposeLegitimateInterests: [1] },
    { ...granular, extraConsent: true },
    { ...granular, vendorConsents: ['65001'] },
    {},
  ])
    assert.throws(() => p.save(change))
  assert.equal(p.read().choices, null)
  assert.deepEqual(p.save(granular).choices, granular)
  assert.equal(p.read().vendorListVersion, 4000)
})

test('all explicit human choices in the workshop match the model', async () => {
  const p = await createTcfPreview(options())
  p.show()
  assert.deepEqual(p.save(allowedChoice(exampleNotice)).choices, allowedChoice(exampleNotice))
})

test('reentrant preference changes notify listeners in revision order', async () => {
  const p = await createTcfPreview(options())
  const received = []
  p.addListener(({ state }) => {
    if (state === 'showing') p.save(granular)
  })
  p.addListener(({ state }) => received.push(state))
  p.show()
  assert.deepEqual(received, ['unknown', 'showing', 'decided'])
  assert.equal(p.read().state, 'decided')
})

test('invalid, obsolete or URL-only GVL inputs do not start a network load', async () => {
  const dead = options()
  dead.gvl.vendors[65001].deletedDate = '2025-01-01T00:00:00Z'
  const old = options()
  old.gvl.tcfPolicyVersion = 4
  for (const input of [
    dead,
    old,
    options({ gvl: 'https://example.invalid' }),
    options({ disclosedVendorIds: [100] }),
    options({ disclosedVendorIds: [65001, 65001] }),
    options({ consentLanguage: 'XX' }),
  ]) {
    await assert.rejects(createTcfPreview(input))
  }
})

test('official SDK round trips the mandatory disclosed-vendors segment after rejection', async () => {
  const { modelFor } = await prepareDisclosure(options())
  const model = modelFor(emptyChoice())
  assert.equal(model.cmpId, 0) // Never populated in the unregistered harness.
  const segment = SegmentEncoder.encode(model, Segment.VENDORS_DISCLOSED)
  const decoded = SegmentEncoder.decode(segment, new TCModel(), Segment.VENDORS_DISCLOSED)
  assert.deepEqual([...decoded.vendorsDisclosed.values()], [65001, 65002])
  assert.equal(segment.includes('.'), false) // A standalone non-core fragment has no TC String.
  assert.deepEqual([...decoded.vendorConsents.values()], [])
})

test('publisher restrictions govern effective bases and are actually carried on the SDK model', async () => {
  const input = options({
    publisherRestrictions: [
      { vendorId: 65001, purposeId: 10, type: 1 }, // LI to consent
      { vendorId: 65002, purposeId: 7, type: 2 }, // consent to LI
      { vendorId: 65002, purposeId: 1, type: 0 }, // prohibit
    ],
  })
  input.gvl.vendors[65001].flexiblePurposes = [10]
  input.gvl.vendors[65002].flexiblePurposes = [7]
  const { modelFor, initialDisclosure } = await prepareDisclosure(input)
  const model = modelFor({
    ...emptyChoice(),
    purposeConsents: [10],
    purposeLegitimateInterests: [7],
    vendorConsents: [65001],
    vendorLegitimateInterests: [65002],
  })
  assert.deepEqual(
    model.publisherRestrictions.getRestrictions(65001).map((r) => r.hash),
    ['10-1']
  )
  assert.deepEqual(
    model.publisherRestrictions
      .getRestrictions(65002)
      .map((r) => r.hash)
      .sort(),
    ['1-0', '7-2']
  )
  assert.deepEqual(initialDisclosure.purposeLegitimateInterests, [7])
  assert.deepEqual(initialDisclosure.vendorLegitimateInterests, [65002])
  assert.throws(() => modelFor({ ...emptyChoice(), purposeConsents: [7] }))
  assert.throws(() => modelFor({ ...emptyChoice(), vendorConsents: [65002] }))
})

test('duplicate, ineligible and non-flexible publisher overrides are refused', async () => {
  for (const restrictions of [
    [{ vendorId: 65002, purposeId: 1, type: 2 }],
    [{ vendorId: 65002, purposeId: 7, type: 2 }],
    [{ vendorId: 65001, purposeId: 10, type: 3 }],
    [
      { vendorId: 65001, purposeId: 10, type: 0 },
      { vendorId: 65001, purposeId: 10, type: 0 },
    ],
  ])
    await assert.rejects(prepareDisclosure(options({ publisherRestrictions: restrictions })))
})

test('staging transport receives rendered transparency, then durable user choices, then withdrawal', async () => {
  const disclosure = await prepareDisclosure(options())
  const events = []
  const transport = {
    issue: choicesFromModel,
    verify: (signal, model) => assert.deepEqual(signal, choicesFromModel(model)),
    publish: (value, visible) => events.push({ value, visible }),
  }
  const future = createValidationLifecycle(disclosure, transport)
  assert.equal(events.length, 0)
  assert.throws(() => future.prepare(granular))
  future.show()
  future.show()
  assert.deepEqual(events[0], {
    visible: true,
    value: {
      ...emptyChoice(),
      purposeLegitimateInterests: [10],
      vendorLegitimateInterests: [65001],
    },
  })
  future.confirm(future.prepare(granular))
  future.show()
  future.confirm(future.prepare(emptyChoice()))
  assert.deepEqual(events.slice(1), [
    { value: granular, visible: false },
    { value: granular, visible: true },
    { value: emptyChoice(), visible: false },
  ])
})

test('returning-visitor transport validates and reuses the attested signal before a later edit', async () => {
  const disclosure = await prepareDisclosure(options())
  const sentinel = Symbol('private fixture')
  const events = []
  const future = createValidationLifecycle(disclosure, {
    issue: choicesFromModel,
    publish: (signal, visible) => events.push([signal, visible]),
    verify: (signal, expected) => {
      if (signal === sentinel) assert.deepEqual(choicesFromModel(expected), granular)
      else assert.deepEqual(signal, choicesFromModel(expected))
    },
  })
  const receipt = { tcString: sentinel, choices: granular }
  assert.throws(() => future.restore({ ...receipt, tcString: null }))
  assert.equal(events.length, 0)
  future.restore(receipt)
  assert.throws(() => future.restore(receipt))
  future.show()
  future.confirm(future.prepare(emptyChoice()))
  assert.deepEqual(events, [
    [sentinel, false],
    [sentinel, true],
    [emptyChoice(), false],
  ])
})

test('unregistered installation is closed before any stub or CMP global can be installed', async () => {
  assert.equal(globalThis.__tcfapi, undefined)
  await assert.rejects(startValidationInstallation(), /enrollment/)
  assert.throws(() => new CmpApi(undefined, 1, true), /Invalid cmpId/)
  assert.equal(globalThis.__tcfapi, undefined)
})

test('queued and repeated frame callbacks reach the original requester using its message format and origin', () => {
  for (const serialized of [false, true]) {
    const messages = []
    const call = { __tcfapiCall: { command: 'addEventListener', version: 2, callId: 'test' } }
    const event = {
      data: serialized ? JSON.stringify(call) : call,
      origin: 'https://frame.example.invalid',
      source: { postMessage: (data, origin) => messages.push({ data, origin }) },
    }
    let listener
    handleFrameCall((command, version, callback) => {
      assert.equal(command, 'addEventListener')
      assert.equal(version, 2)
      listener = callback
    }, event)
    assert.equal(messages.length, 0)
    listener('first', true)
    listener('changed', true)
    assert.deepEqual(
      messages.map(({ data }) => (serialized ? JSON.parse(data) : data).__tcfapiReturn),
      ['first', 'changed'].map((returnValue) => ({ callId: 'test', success: true, returnValue }))
    )
    assert.ok(messages.every((reply) => reply.origin === event.origin))
  }
})

test('frames cannot invoke installation, persistence or administrative commands', () => {
  const replies = []
  for (const command of ['setGdprApplies', 'save', 'restore', 'disable']) {
    handleFrameCall(() => assert.fail('command reached the CMP'), {
      origin: 'https://frame.example.invalid',
      source: { postMessage: (reply) => replies.push(reply) },
      data: { __tcfapiCall: { version: 2, command, callId: command } },
    })
  }
  assert.ok(replies.length === 4 && replies.every((r) => r.__tcfapiReturn.success === false))
})

test('listener receives a loading ID immediately, survives SDK attachment, and removes cleanly', () => {
  for (const firstEvent of ['cmpuishown', 'tcloaded']) {
    const api = createLoadingInterface(exampleGvl)
    const statuses = []
    const ids = []
    api.dispatch('addEventListener', 2, (data, success) => {
      assert.equal(success, true)
      statuses.push(data.eventStatus ?? data.cmpStatus)
      ids.push(data.listenerId)
    })
    let nativeChange
    api.attach((command, version, callback) => {
      assert.equal(command, 'addEventListener')
      assert.equal(version, 2)
      nativeChange = callback
      callback({ eventStatus: firstEvent, listenerId: 1000 }, true)
    })
    assert.deepEqual(statuses, ['loading'])
    api.observeFirstUpdate()
    api.observeFirstUpdate()
    nativeChange({ eventStatus: 'useractioncomplete' }, true)
    assert.deepEqual(statuses, ['loading', firstEvent, 'useractioncomplete'])
    assert.deepEqual(ids, [1, 1, 1])
    let late
    api.dispatch('addEventListener', 2, (value) => {
      late = value
    })
    assert.deepEqual(late, { eventStatus: 'useractioncomplete', listenerId: 2 })
    api.dispatch('removeEventListener', 2, (ok) => assert.equal(ok, true), 1)
    api.dispatch('removeEventListener', 2, (ok) => assert.equal(ok, false), 1)
    nativeChange({ eventStatus: 'cmpuishown' }, true)
    assert.equal(statuses.length, 3)
    assert.equal(late.eventStatus, 'cmpuishown')
  }
})

test('optional vendor list reads use only the pinned document', () => {
  const api = createLoadingInterface(exampleGvl)
  api.dispatch(
    'getVendorList',
    2,
    (list, ok) => {
      assert.equal(ok, true)
      assert.equal(list.vendorListVersion, 4000)
      list.vendors[65001].name = 'mutated'
    },
    4000
  )
  api.dispatch('getVendorList', 2, (list) =>
    assert.equal(list.vendors[65001].name, 'Example Analytics')
  )
  api.dispatch(
    'getVendorList',
    2,
    (list, ok) => {
      assert.equal(ok, false)
      assert.equal(list, null)
    },
    3999
  )
})
