import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createValidationLifecycle } from './validation.mjs'
import { openReceiptHost } from './receipt-host.mjs'
import { scopedReceiptService, purgeExpiredReceipts } from './receipt-store.mjs'
import { prepareDisclosure, choicesFromModel } from './model.mjs'
import { exampleGvl } from './example-gvl.mjs'
import { emptyChoice } from '../ui/choices.mjs'
import { createEnrolledReceiptVerifier, verifyDecodedSignal } from './verify-signal.mjs'
import { createLoadingInterface } from './listeners.mjs'

const granted = { ...emptyChoice(), purposeConsents: [8], vendorConsents: [65001] }
const scope = {
  tenant: 'demo',
  origin: 'https://shop.example.invalid',
  subject: 'synthetic',
  noticeId: 'fixture-content-hash',
  lifetimeMs: 5000,
}
const disclosure = await prepareDisclosure({
  gvl: exampleGvl,
  disclosedVendorIds: [65001, 65002],
  publisherCountryCode: 'US',
  consentLanguage: 'en',
})
// This deliberately cannot parse as a TC String.
const issue = (model) => 'private fixture ' + JSON.stringify(choicesFromModel(model))
const verify = (signal, model) => assert.equal(signal, issue(model))
function storage(db, overrides = {}) {
  return scopedReceiptService(db, {
    ...scope,
    verify: (c) => verify(c.tcString, disclosure.modelFor(c.choices)),
    ...overrides,
  })
}
async function visitor(service, now = Date.now) {
  const events = []
  const lifecycle = createValidationLifecycle(disclosure, {
    issue,
    verify,
    publish: (signal, visible) => events.push({ signal, visible }),
  })
  const app = await openReceiptHost(lifecycle, service, scope.noticeId, now)
  return { app, events }
}

test('saved choice and exact candidate survive a database reopen and restore together', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cmp-receipt-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'receipts.sqlite')
  let db = new DatabaseSync(path)
  try {
    const fresh = await visitor(storage(db))
    fresh.app.show()
    const receipt = await fresh.app.save(granted)
    assert.equal(fresh.events[1].signal, receipt.tcString)
    db.close()
    db = new DatabaseSync(path)
    const stored = storage(db).read()
    assert.deepEqual(stored.receipt, receipt)
    const returning = await visitor(storage(db))
    assert.deepEqual(returning.events, [{ signal: receipt.tcString, visible: false }])
    returning.app.show()
    await returning.app.save(emptyChoice())
    assert.notEqual(storage(db).read().receipt.tcString, receipt.tcString)
    assert.equal(storage(db, { subject: 'other' }).read().receipt, null)
    assert.equal(storage(db, { tenant: 'other' }).read().receipt, null)
    assert.equal(storage(db, { origin: 'https://other.example.invalid' }).read().receipt, null)
    assert.equal(storage(db, { noticeId: 'next' }).read().receipt, null)
  } finally {
    db.close()
  }
})

test('failed write and lost response never confirm; retry persists only one receipt', async (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const backing = storage(db)
  let attempt = 0
  const seen = []
  const { app, events } = await visitor({
    read: backing.read,
    commit: (candidate) => {
      seen.push(candidate)
      if (++attempt === 1) throw new Error('offline')
      const result = backing.commit(candidate)
      if (attempt === 2) throw new Error('response lost')
      return result
    },
  })
  app.show()
  await assert.rejects(app.save(granted), /offline/)
  assert.equal(backing.read().receipt, null)
  await assert.rejects(app.save(granted), /response lost/)
  assert.equal(events.length, 1)
  await app.save(granted)
  assert.equal(events.length, 2)
  assert.equal(new Set(seen.map((c) => c.requestId)).size, 1)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tcf_receipts').get().n, 1)
})

test('stale and overlapping confirmations cannot publish old grants', async (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const backing = storage(db)
  const loser = await visitor(backing)
  const winner = await visitor(backing)
  winner.app.show()
  loser.app.show()
  await winner.app.save(emptyChoice())
  await assert.rejects(loser.app.save(granted), /conflict/)
  assert.equal(loser.events.length, 1)
  let release
  const blocker = new Promise((resolve) => {
    release = resolve
  })
  const slow = await visitor({
    read: backing.read,
    commit: async (c) => {
      const ack = backing.commit(c)
      await blocker
      return ack
    },
  })
  slow.app.show()
  const inFlight = slow.app.save(granted)
  await assert.rejects(slow.app.save(emptyChoice()), /idle/)
  const newer = await visitor(backing)
  newer.app.show()
  await newer.app.save(emptyChoice())
  release()
  await assert.rejects(inFlight, /changed/)
  assert.equal(slow.events.length, 2) // Restoration and notice only.
})

test('retired browser context does not publish a late confirmation', async (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const backing = storage(db)
  let release
  const wait = new Promise((resolve) => {
    release = resolve
  })
  const v = await visitor({
    read: backing.read,
    commit: async (c) => {
      const ack = backing.commit(c)
      await wait
      return ack
    },
  })
  v.app.show()
  const inFlight = v.app.save(granted)
  v.app.retire()
  release()
  await assert.rejects(inFlight, /changed/)
  assert.equal(v.events.length, 1)
})

test('server rejects mismatched signals and expired decisions cannot restore older grants', async (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  let time = 100
  const now = () => time
  const long = storage(db, { now })
  const v = await visitor(long, now)
  v.app.show()
  await v.app.save(granted)
  assert.throws(() =>
    long.commit({
      noticeId: scope.noticeId,
      requestId: crypto.randomUUID(),
      expectedRevision: long.read().revision,
      choices: emptyChoice(),
      tcString: 'altered',
    })
  )
  const short = storage(db, { now, lifetimeMs: 20 })
  const changed = await visitor(short, now)
  changed.app.show()
  await changed.app.save(emptyChoice())
  time += 30
  assert.equal(short.read().receipt, null)
  purgeExpiredReceipts(db, time)
  assert.deepEqual(long.read(), { revision: null, receipt: null })
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tcf_receipts').get().n, 1)
  assert.deepEqual((await visitor(long, now)).events, [])
  await assert.rejects(createEnrolledReceiptVerifier(), /enrollment/)
})

test('decoded capture verifies UI metadata and equal UTC dates without issuing a wire value', () => {
  const expected = disclosure.modelFor(granted)
  const model = () => disclosure.modelFor(granted)
  const identity = { cmpId: expected.cmpId, cmpVersion: expected.cmpVersion } // Unassigned SDK defaults.
  const now = Date.now()
  verifyDecodedSignal(model(), expected, identity, now)
  for (const [key, value] of [
    ['consentScreen', 2],
    ['purposeOneTreatment', true],
    ['useNonStandardTexts', true],
  ]) {
    const altered = model()
    altered[key] = value
    assert.throws(() => verifyDecodedSignal(altered, expected, identity, now))
  }
  const today = expected.created.getTime()
  for (const [created, updated] of [
    [NaN, NaN],
    [today, today - 86400000],
    [today + 1, today + 1],
    [today + 86400000, today + 86400000],
    [0, 0],
  ]) {
    const altered = model()
    altered.created = new Date(created)
    altered.lastUpdated = new Date(updated)
    assert.throws(() => verifyDecodedSignal(altered, expected, identity, now))
  }
})

test('pending or failed saves stop cached vendor reads and new subscriptions from seeing an old grant', () => {
  const bridge = createLoadingInterface(exampleGvl)
  let emit
  bridge.attach((_command, _version, cb) => {
    emit = cb
    cb({ eventStatus: 'tcloaded', tcString: 'private fixture' }, true)
  })
  bridge.observeFirstUpdate()
  const observed = []
  bridge.dispatch('addEventListener', 2, (value) => observed.push(value))
  bridge.suspend()
  bridge.dispatch('getTCData', 2, (value, ok) => {
    assert.equal(value, null)
    assert.equal(ok, false)
  })
  emit({ eventStatus: 'useractioncomplete', tcString: 'stale' }, true)
  let late
  bridge.dispatch('addEventListener', 2, (value) => {
    late = value
  })
  assert.equal(late.tcString, undefined)
  assert.equal(observed.at(-1).cmpStatus, 'loading')
  assert.equal(observed.at(-1).tcString, undefined)
  bridge.allowUpdate()
  emit({ eventStatus: 'useractioncomplete', tcString: 'private refusal' }, true)
  assert.equal(observed.at(-1).tcString, 'private refusal')
})

test('an enrolled notice round trip retires its saved signal and old tab revision', async (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const original = storage(db)
  const first = await visitor(original)
  first.app.show()
  const receipt = await first.app.save(granted)
  const overseas = storage(db, { noticeId: 'other-regional-notice' })
  assert.equal(overseas.current().receipt, null)
  assert.equal(original.current().receipt.revision, receipt.revision)
  const moved = overseas.read()
  assert.equal(moved.receipt, null)
  assert.equal(original.current().receipt, null)
  assert.equal(overseas.current().revision, moved.revision)
  const home = original.read()
  assert.notEqual(home.revision, receipt.revision)
  assert.equal(home.receipt, null)
  first.app.show()
  await assert.rejects(first.app.save(granted), /conflict/)
  const returned = await visitor(original)
  assert.deepEqual(returned.events, [])
  returned.app.show()
  assert.notEqual((await returned.app.save(granted)).revision, receipt.revision)
})

test('the enrolled store never restores a receipt from a legacy installation without a regional head', async (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const store = storage(db)
  const original = await visitor(store)
  original.app.show()
  const { revision } = await original.app.save(granted)
  db.exec(`CREATE TABLE tcf_heads(scope TEXT, subject TEXT, revision TEXT);
    INSERT INTO tcf_heads SELECT scope,subject,revision FROM tcf_receipts;
    DELETE FROM consent_notice_head;`)
  const migrated = storage(db)
  assert.equal(migrated.current().receipt, null)
  assert.equal(migrated.read().receipt, null)
  const fresh = await visitor(migrated)
  assert.deepEqual(fresh.events, [])
  fresh.app.show()
  assert.notEqual((await fresh.app.save(granted)).revision, revision)
})
