import test from 'node:test'
import assert from 'node:assert/strict'
import { pendingChanges } from './pending.mjs'
test('only explicit denials survive reload as retryable intents', () => {
  const values = new Map()
  const storage = () => ({
    keys: () => [...values.keys()],
    getItem: (k) => values.get(k),
    setItem: (k, v) => values.set(k, v),
    removeItem: (k) => values.delete(k),
  })
  const make = () => pendingChanges(storage, 'scoped')
  make().put({ requestId: 'first', action: 'accept' })
  assert.equal(make().read().action, null)
  make().put({ requestId: 'second', action: 'withdraw', noticeId: 'v', revision: 'r' })
  make().clear('first')
  assert.equal(make().read().action, 'withdraw')
  make().clear('second')
  assert.equal(make().read(), null)
})
test('unavailable or malformed storage keeps optional dispatch blocked', () => {
  const changes = pendingChanges(() => {
    throw Error('unavailable')
  }, 'demo')
  assert.ok(changes.read())
  changes.put({ requestId: 'a', action: 'reject' })
  assert.equal(changes.read().action, 'reject')
  changes.clear('a')
  assert.ok(changes.read())
})
