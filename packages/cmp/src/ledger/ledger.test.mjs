import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fingerprint } from '../conformance/vendor-snapshot.mjs'
import { randomUUID } from 'node:crypto'
import { DecisionError, Ledger, lifetime } from './ledger.mjs'
import { selectRegionalPolicy } from '../regions.mjs'
import { profile } from './fixture.mjs'
import { allowedChoice, emptyChoice } from '../ui/choices.mjs'
import { capture, mayDispatch, permissionsFor } from '../decisions.mjs'
import { googleConsent, shopifyConsent } from '../adapters.mjs'

const shop = profile('example-store')
const second = profile('second-store')
function command(action = 'accept', revision = null, choice = allowedChoice(shop.notice)) {
  return { action, revision, choice, noticeId: shop.noticeId, requestId: randomUUID() }
}

test('renewed consent cannot resurrect a queued event, including after an idempotent retry', (t) => {
  const ledger = new Ledger()
  t.after(() => ledger.close())
  const subject = 'local-example'
  assert.equal(capture(ledger.state(shop, subject, false), 'analytics'), null)
  const accept = command()
  const yes = ledger.save(shop, subject, false, accept)
  const claim = capture(yes, 'analytics')
  assert.ok(mayDispatch(claim, yes, 'analytics'))
  assert.equal(mayDispatch(claim, yes, 'advertising'), false)
  const no = ledger.save(shop, subject, false, command('withdraw', yes.receiptId, emptyChoice()))
  assert.equal(ledger.save(shop, subject, false, accept).receiptId, no.receiptId)
  assert.equal(mayDispatch(claim, no, 'analytics'), false)
  assert.throws(
    () => ledger.save(shop, subject, false, command('accept', yes.receiptId)),
    /changed/
  )
  const again = ledger.save(shop, subject, false, command('accept', no.receiptId))
  assert.equal(mayDispatch(claim, again, 'analytics'), false)
  assert.equal(ledger.db.prepare('SELECT COUNT(*) AS count FROM receipt').get().count, 3)
})

test('unknown and fabricated purposes, vendors, and misleading actions are refused', (t) => {
  const ledger = new Ledger()
  t.after(() => ledger.close())
  for (const choice of [
    null,
    { ...emptyChoice(), vendorConsents: [999999] },
    { ...emptyChoice(), email: 'private' },
  ]) {
    assert.throws(
      () => ledger.save(shop, 'browser', false, command('save', null, choice)),
      /Invalid/
    )
  }
  assert.throws(() => ledger.save(shop, 'browser', false, command('reject')), /disagree/)
  assert.throws(
    () => ledger.save(shop, 'browser', false, command('accept', null, emptyChoice())),
    /disagree/
  )
  const onlyAnalytics = { ...emptyChoice(), purposeConsents: [1, 8], vendorConsents: [65001] }
  const state = ledger.save(shop, 'browser', false, command('save', null, onlyAnalytics))
  assert.deepEqual(state.permissions, { analytics: true, advertising: false })
  assert.throws(
    () => ledger.save(shop, 'browser', false, { ...command(), requestId: 'bad' }),
    /Refresh/
  )
})

test('service scope, sticky GPC and expiry fail closed', (t) => {
  let now = Date.now()
  const ledger = new Ledger(':memory:', () => now)
  t.after(() => ledger.close())
  const first = ledger.save(shop, 'browser', false, command())
  const claim = capture(first, 'advertising', now)
  assert.equal(
    mayDispatch(claim, ledger.state(second, 'browser', false), 'advertising', now),
    false
  )
  assert.equal(
    mayDispatch(claim, ledger.state(shop, 'different', false), 'advertising', now),
    false
  )
  assert.equal(ledger.state(shop, 'browser', true).permissions.advertising, false)
  assert.deepEqual(ledger.state(shop, 'browser', false).permissions, {
    analytics: true,
    advertising: false,
  })
  now += lifetime
  assert.equal(mayDispatch(claim, first, 'advertising', now), false)
  assert.equal(ledger.state(shop, 'browser', false).choice, null)
  assert.equal(ledger.db.prepare('SELECT COUNT(*) AS n FROM receipt').get().n, 0)
})

test('receipt and exact notice survive reopening the store', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'cmp-ledger-')), 'fixture.sqlite')
  const first = new Ledger(file)
  const saved = first.save(shop, 'browser', false, command())
  first.close()
  const reopened = new Ledger(file)
  try {
    assert.deepEqual(reopened.state(shop, 'browser', false), saved)
    const content = JSON.parse(
      reopened.db
        .prepare('SELECT n.snapshot FROM receipt r JOIN notice n ON n.id=r.notice WHERE r.id=?')
        .get(saved.receiptId).snapshot
    )
    assert.deepEqual(content.appearance, shop.appearance)
    assert.equal(content.appearanceSha256, fingerprint(JSON.stringify(content.appearance)))
    assert.equal(content.notice.publisher, shop.notice.publisher)
    assert.deepEqual(content.rules, shop.rules)
    assert.notEqual(reopened.latest(shop, 'browser').subject, 'browser')
    const overseas = new Ledger(file)
    try {
      overseas.state(eu, 'browser', false)
      assert.equal(reopened.dispatchState(shop.tenant, 'browser', lookup).policy.id, eu.policy.id)
      const home = reopened.state(shop, 'browser', false)
      assert.equal(home.receiptId, null)
      assert.throws(
        () => overseas.save(shop, 'browser', false, command('accept', saved.revision)),
        conflict
      )
    } finally {
      overseas.close()
    }
  } finally {
    reopened.close()
  }
})

test('platform settings never promote analytics consent into marketing', () => {
  assert.deepEqual(googleConsent({ analytics: true }), {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  })
  assert.deepEqual(shopifyConsent({ analytics: true }), {
    analytics: true,
    marketing: false,
    preferences: false,
    sale_of_data: false,
  })
})

test("one vendor's purpose consent cannot authorize an operation forbidden to another vendor", () => {
  const choice = allowedChoice(shop.notice)
  const vendors = shop.notice.vendors.map((v) =>
    v.id === 65002 ? { ...v, consent: { 7: 14 } } : v
  )
  assert.deepEqual(permissionsFor(shop.rules, vendors, choice, false), {
    analytics: true,
    advertising: false,
  })
})

test('an operation requiring a special feature checks both the declaration and explicit opt-in', () => {
  const rules = { audience: { ...shop.rules.advertising, specialFeatureIds: [2] } }
  const choice = allowedChoice(shop.notice)
  assert.equal(permissionsFor(rules, shop.notice.vendors, choice, false).audience, true)
  assert.equal(
    permissionsFor(rules, shop.notice.vendors, { ...choice, specialFeatureOptins: [] }, false)
      .audience,
    false
  )
  assert.equal(
    permissionsFor(
      { audience: { ...shop.rules.analytics, specialFeatureIds: [2] } },
      shop.notice.vendors,
      choice,
      false
    ).audience,
    false
  )
})

const eu = profile('example-store', selectRegionalPolicy({ country: 'DE' }))
const us = profile('example-store', selectRegionalPolicy({ country: 'US', subdivision: 'CA' }))
const lookup = (tenant, id) => [eu, us].find((p) => p.tenant === tenant && p.policy.id === id)
function propose(policy, state, action = 'accept', choice = allowedChoice(policy.notice)) {
  return { ...command(action, state.revision, choice), noticeId: policy.noticeId }
}
const conflict = (e) => e instanceof DecisionError && e.status === 409
const denied = { analytics: false, advertising: false }

test('a policy round trip fences stale proposals, duplicate requests and queued events', (t) => {
  const ledger = new Ledger()
  t.after(() => ledger.close())
  const subject = 'traveller'
  const fresh = ledger.state(eu, subject, false)
  const original = propose(eu, fresh)
  const accepted = ledger.save(eu, subject, false, original)
  const stale = propose(eu, accepted)
  const queued = capture(accepted, 'analytics')
  assert.ok(mayDispatch(queued, ledger.dispatchState(eu.tenant, subject, lookup), 'analytics'))

  const overseas = ledger.state(us, subject, false)
  assert.deepEqual(overseas.policy, us.policy)
  assert.equal(overseas.choice, null)
  assert.deepEqual(overseas.permissions, denied)
  assert.equal(ledger.dispatchState(eu.tenant, subject, lookup).policy.id, us.policy.id)
  assert.throws(() => ledger.save(eu, subject, false, stale), conflict)
  assert.equal(ledger.dispatchState(eu.tenant, subject, lookup).revision, overseas.revision)

  const returned = ledger.state(eu, subject, false)
  assert.equal(returned.receiptId, null)
  assert.notEqual(returned.revision, fresh.revision)
  assert.notEqual(returned.revision, accepted.revision)
  assert.notEqual(returned.revision, overseas.revision)
  assert.throws(() => ledger.save(eu, subject, false, stale), conflict)
  assert.throws(() => ledger.save(eu, subject, false, original), conflict)
  assert.throws(() => ledger.save(eu, subject, false, propose(eu, fresh)), conflict)
  const renewed = ledger.save(eu, subject, false, propose(eu, returned))
  const current = ledger.dispatchState(eu.tenant, subject, lookup)
  assert.equal(mayDispatch(queued, current, 'analytics'), false)
  assert.ok(mayDispatch(capture(renewed, 'analytics'), current, 'analytics'))
})

test('server dispatch requires the current registered policy, version and archived notice', (t) => {
  const ledger = new Ledger()
  t.after(() => ledger.close())
  const first = ledger.state(eu, 'browser', false)
  const yes = ledger.save(eu, 'browser', false, propose(eu, first))
  const queued = capture(yes, 'advertising')
  const revised = profile(eu.tenant, { ...eu.policy, version: eu.policy.version + 1 })
  for (const resolve of [() => undefined, () => revised, () => ({ ...eu, noticeId: 'replaced' })])
    assert.equal(ledger.dispatchState(eu.tenant, 'browser', resolve), null)
  const next = ledger.state(revised, 'browser', false)
  assert.equal(next.choice, null)
  assert.throws(() => ledger.save(eu, 'browser', false, propose(eu, yes)), conflict)
  const back = ledger.state(eu, 'browser', false)
  assert.equal(mayDispatch(queued, back, 'advertising'), false)
  const archived = ledger.db.prepare('SELECT snapshot FROM notice WHERE id=?').get(yes.noticeId)
  assert.deepEqual(JSON.parse(archived.snapshot).policy, eu.policy)
})

test('full refusals and withdrawals carry across policies; a partial choice cannot broaden', (t) => {
  const ledger = new Ledger()
  t.after(() => ledger.close())
  for (const action of ['reject', 'withdraw', 'save']) {
    const before = ledger.state(us, action, false)
    const saved = ledger.save(us, action, false, propose(us, before, action, emptyChoice()))
    const moved = ledger.state(eu, action, false)
    assert.deepEqual(moved.choice, emptyChoice())
    assert.equal(moved.lastRequestId, saved.lastRequestId)
    assert.equal(moved.receiptId, null)
    assert.deepEqual(moved.permissions, denied)
    assert.deepEqual(ledger.state(us, action, false).permissions, denied)
  }
  const analyticsOnly = { ...emptyChoice(), purposeConsents: [1, 8], vendorConsents: [65001] }
  const before = ledger.state(us, 'mixed', false)
  const partial = ledger.save(us, 'mixed', false, propose(us, before, 'save', analyticsOnly))
  assert.deepEqual(partial.permissions, { analytics: true, advertising: false })
  const moved = ledger.state(eu, 'mixed', false)
  assert.equal(moved.choice, null)
  assert.deepEqual(moved.permissions, denied)
})

test('an unanswered notice change also fences a first-use null revision', (t) => {
  const ledger = new Ledger()
  t.after(() => ledger.close())
  const before = ledger.state(eu, 'browser', false)
  ledger.state(us, 'browser', false)
  const back = ledger.state(eu, 'browser', false)
  assert.throws(() => ledger.save(eu, 'browser', false, propose(eu, before)), conflict)
  assert.ok(ledger.save(eu, 'browser', false, propose(eu, back)).receiptId)
})

test('a GPC objection survives travel and expiry cannot activate an earlier suppressed grant', (t) => {
  let time = Date.now()
  const ledger = new Ledger(':memory:', () => time)
  t.after(() => ledger.close())
  ledger.state(us, 'browser', true)
  time += 1000
  const moved = ledger.state(eu, 'browser', false)
  assert.equal(moved.gpcActive, true)
  const grant = ledger.save(eu, 'browser', false, propose(eu, moved))
  assert.deepEqual(grant.permissions, { analytics: true, advertising: false })
  time += lifetime - 500
  const dispatch = ledger.dispatchState(eu.tenant, 'browser', lookup)
  assert.equal(dispatch.gpcActive, true)
  assert.deepEqual(dispatch.permissions, { analytics: true, advertising: false })
  assert.equal(dispatch.receiptId, grant.receiptId)
  const other = ledger.state(eu, 'other', false)
  assert.equal(other.gpcActive, false)
})

test('an observed pending choice fences background sends until a new receipt is committed', (t) => {
  const ledger = new Ledger()
  t.after(() => ledger.close())
  const fresh = ledger.state(eu, 'browser', false)
  const request = propose(eu, fresh)
  const yes = ledger.save(eu, 'browser', false, request)
  const claim = capture(yes, 'analytics')
  assert.equal(
    ledger.state(eu, 'browser', false, { pending: [request.requestId] }).requiresConfirmation,
    false
  )
  const held = ledger.state(eu, 'browser', false, { pending: [randomUUID()] })
  assert.equal(held.requiresConfirmation, true)
  assert.equal(held.receiptId, null)
  assert.deepEqual(held.permissions, denied)
  assert.equal(ledger.state(eu, 'browser', false).revision, yes.revision)
  ledger.save(eu, 'browser', false, request)
  assert.equal(ledger.dispatchState(eu.tenant, 'browser', lookup), null)
  const replacement = ledger.save(eu, 'browser', false, propose(eu, yes))
  const current = ledger.dispatchState(eu.tenant, 'browser', lookup)
  assert.equal(mayDispatch(claim, current, 'analytics'), false)
  assert.ok(mayDispatch(capture(replacement, 'analytics'), current, 'analytics'))
})

test('receipts from an installation without recorded policy authority never grant dispatch', (t) => {
  const ledger = new Ledger()
  t.after(() => ledger.close())
  const fresh = ledger.state(eu, 'browser', false)
  const yes = ledger.save(eu, 'browser', false, propose(eu, fresh))
  // Simulate the two tables missing in a pre-regional installation.
  ledger.db.exec('DELETE FROM receipt_submission; DELETE FROM consent_notice_head;')
  assert.equal(ledger.dispatchState(eu.tenant, 'browser', lookup), null)
  const next = ledger.state(eu, 'browser', false)
  assert.equal(next.receiptId, null)
  assert.deepEqual(next.permissions, denied)
  assert.throws(() => ledger.save(eu, 'browser', false, propose(eu, yes)), conflict)
  assert.ok(ledger.save(eu, 'browser', false, propose(eu, next)).receiptId)
})
