// The full SDK queues addEventListener while its first TCModel is pending.
// Keep a stable public listener ID across that transition and subsequent revisions.
export function createLoadingInterface(pinnedGvl) {
  let sdk
  let observing = false
  let suspended = false
  let nextId = 1
  let current = { gdprApplies: true, cmpStatus: 'loading' }
  const queue = []
  const listeners = new Map()
  const pending = []
  let notifying = false

  function notify(id, revision) {
    const callback = listeners.get(id)
    if (callback) callback({ ...structuredClone(revision), listenerId: id }, true)
  }

  function dispatch(...args) {
    if (!args.length) return queue
    const [command, version, callback, parameter] = args
    if (typeof callback !== 'function') return
    if (version !== 2) return callback(null, false)
    if (command === 'addEventListener') {
      const id = nextId++
      listeners.set(id, callback)
      try {
        notify(id, current)
      } catch {
        listeners.delete(id)
      }
    } else if (command === 'removeEventListener') {
      callback(listeners.delete(parameter))
    } else if (command === 'getVendorList') {
      if (parameter === undefined || parameter === pinnedGvl.vendorListVersion) {
        callback(structuredClone(pinnedGvl), true)
      } else {
        callback(null, false)
      }
    } else if (suspended && command === 'getTCData') {
      callback(null, false)
    } else if (suspended && command === 'ping') {
      callback({ gdprApplies: true, cmpLoaded: false, cmpStatus: 'loading' }, true)
    } else if (command === 'ping' && !sdk) {
      callback({ gdprApplies: true, cmpLoaded: false, cmpStatus: 'stub' }, true)
    } else if (command === 'getTCData' && !sdk) {
      queue.push(args)
    } else if (command === 'getTCData' || command === 'ping') {
      sdk(...args)
    } else {
      callback(null, false)
    }
  }

  function broadcast(data) {
    current = data
    pending.push([data, [...listeners.keys()]])
    if (notifying) return
    notifying = true
    try {
      while (pending.length) {
        const [revision, audience] = pending.shift()
        for (const id of audience) {
          try {
            notify(id, revision)
          } catch {
            listeners.delete(id)
          }
        }
      }
    } finally {
      notifying = false
    }
  }

  function observeFirstUpdate() {
    if (observing) return
    observing = true
    // Subscribe after the first update. If subscribed earlier, the SDK would
    // replay its internal subscription through the public facade on initialization.
    sdk('addEventListener', 2, (data, success) => {
      if (!success || !data) return
      if (!suspended) broadcast(data)
    })
  }
  return {
    dispatch,
    attach: (fullApi) => {
      sdk = fullApi
    },
    observeFirstUpdate,
    suspend() {
      if (suspended) return
      suspended = true
      broadcast({ gdprApplies: true, cmpStatus: 'loading' })
    },
    allowUpdate() {
      suspended = false
    },
  }
}
