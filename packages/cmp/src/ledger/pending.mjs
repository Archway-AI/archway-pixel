const lifetime = 180 * 86_400_000

// Each in-flight choice owns its own cookie. An acknowledgement in one tab
// cannot clear a different tab's unacknowledged refusal.
export function pendingChanges(storage, key, now = Date.now) {
  const prefix = key + '_intent_'
  const blocked = { requestId: null, action: null }
  const memory = new Map()
  let writable = false
  try {
    const probe = key + '_check'
    storage().setItem(probe, '1')
    writable = storage().getItem(probe) === '1'
    storage().removeItem(probe)
  } catch {
    writable = false
  }

  function all() {
    const entries = new Map(memory)
    try {
      for (const name of storage().keys()) {
        if (!name.startsWith(prefix)) continue
        const raw = storage().getItem(name)
        if (!raw) continue
        const entry = JSON.parse(raw)
        if (typeof entry.requestId !== 'string' || name !== prefix + entry.requestId)
          return [blocked]
        if (Number.isFinite(entry.at) && now() >= entry.at + lifetime) storage().removeItem(name)
        else entries.set(entry.requestId, entry)
      }
    } catch {
      return entries.size ? [...entries.values()] : [blocked]
    }
    if (!writable && !entries.size) return [blocked]
    return [...entries.values()]
  }
  function put({ requestId, noticeId, revision, action }) {
    const entry = {
      requestId,
      noticeId,
      revision,
      action: ['withdraw', 'reject'].includes(action) ? action : null,
      at: now(),
    }
    memory.set(requestId, entry)
    const name = prefix + requestId
    try {
      const raw = JSON.stringify(entry)
      storage().setItem(name, raw)
      if (storage().getItem(name) === raw) {
        writable = true
        memory.delete(requestId)
      } else writable = false
    } catch {
      writable = false
    }
  }
  function clear(id) {
    if (!id) return
    try {
      storage().removeItem(prefix + id)
      memory.delete(id)
    } catch {
      writable = false
    }
  }
  function read() {
    const entries = all()
    return entries.find((entry) => entry.action) ?? entries[0] ?? null
  }
  return { read, all, put, clear }
}

// The relay already requires a first-party cookie. Use that same storage
// medium for pending refusals so localStorage quotas cannot resurrect a grant.
export function preferenceCookies(doc, path) {
  const attrs =
    '; SameSite=Strict; Path=' + path + (doc.location.protocol === 'https:' ? '; Secure' : '')
  return {
    keys() {
      return doc.cookie.split(/;\s*/).map((pair) => pair.split('=')[0])
    },
    getItem(key) {
      const pair = doc.cookie.split(/;\s*/).find((value) => value.startsWith(key + '='))
      return pair ? decodeURIComponent(pair.slice(key.length + 1)) : null
    },
    setItem(key, value) {
      doc.cookie = key + '=' + encodeURIComponent(value) + attrs + '; Max-Age=15552000'
    },
    removeItem(key) {
      doc.cookie = key + '=' + attrs + '; Max-Age=0'
    },
  }
}
