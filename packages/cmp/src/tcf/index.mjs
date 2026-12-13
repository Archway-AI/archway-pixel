import { choicesFromModel, prepareDisclosure } from './model.mjs'

// A private state lifecycle for the notice. No vendor API, browser storage or CMP identity.
export async function createTcfPreview(options) {
  const { modelFor, metadata } = await prepareDisclosure(options)
  const listeners = new Map()
  let nextId = 1
  let snapshot = Object.freeze({ ...metadata, state: 'unknown', choices: null })
  const pending = []
  let notifying = false

  function publish(state, choices) {
    snapshot = Object.freeze({ ...metadata, state, choices })
    const revision = snapshot
    pending.push([revision, [...listeners.keys()]])
    if (notifying) return revision
    notifying = true
    const failures = []
    try {
      while (pending.length) {
        const [event, audience] = pending.shift()
        for (const id of audience) {
          try {
            listeners.get(id)?.(event, id)
          } catch (error) {
            failures.push(error)
          }
        }
      }
    } finally {
      notifying = false
    }
    // A subscriber cannot starve other subscribers or roll back an accepted choice.
    // eslint-disable-next-line no-console -- ported from #395: CLI output / listener failure report
    if (failures.length) console.error('Consent preview listener failed', failures.length)
    return revision
  }

  return Object.freeze({
    read: () => snapshot,
    show() {
      return snapshot.state === 'showing' ? snapshot : publish('showing', snapshot.choices)
    },
    save(choices) {
      if (snapshot.state !== 'showing')
        throw new Error('Open the consent notice before recording choices')
      return publish('decided', choicesFromModel(modelFor(choices)))
    },
    addListener(listener) {
      if (typeof listener !== 'function') throw new TypeError('Supply a listener function')
      const id = nextId++
      listeners.set(id, listener)
      try {
        listener(snapshot, id)
      } catch (error) {
        listeners.delete(id)
        throw error
      }
      return id
    },
    removeListener: (id) => listeners.delete(id),
  })
}
