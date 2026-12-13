import { createHash, randomUUID } from 'node:crypto'
import { NoticeHeads, receiptTransaction } from '../notice-head.mjs'

// Reference server transaction for an enrolled validation installation.
// The route supplies its trusted installation and authenticated first-party
// subject on every request. The browser cannot select a tenant or a subject.
export function scopedReceiptService(
  db,
  { tenant, origin, subject, noticeId, lifetimeMs, verify, now = Date.now }
) {
  if (
    ![tenant, origin, subject, noticeId].every((v) => typeof v === 'string' && v.length) ||
    !Number.isSafeInteger(lifetimeMs) ||
    lifetimeMs <= 0 ||
    typeof verify !== 'function'
  ) {
    throw new Error('A trusted scope, subject, retention interval and verifier are required')
  }
  const scope = JSON.stringify([tenant, origin])
  const key = createHash('sha256').update(subject).digest('hex')
  db.exec(`CREATE TABLE IF NOT EXISTS tcf_receipts (
    seq INTEGER PRIMARY KEY, scope TEXT NOT NULL, subject TEXT NOT NULL, notice TEXT NOT NULL,
    revision TEXT NOT NULL UNIQUE, previous TEXT, request TEXT NOT NULL, choices TEXT NOT NULL,
    signal TEXT NOT NULL, recorded INTEGER NOT NULL, expires INTEGER NOT NULL,
    UNIQUE(scope,subject,request));
    CREATE INDEX IF NOT EXISTS tcf_receipt_expiry ON tcf_receipts(expires);`)
  const heads = new NoticeHeads(db, 'tcf')
  const byRevision = db.prepare(
    'SELECT * FROM tcf_receipts WHERE scope=? AND subject=? AND revision=?'
  )
  function result(head, time) {
    const { revision } = head
    const row = revision && byRevision.get(scope, key, revision)
    if (!row || row.notice !== noticeId || row.expires <= time) return { revision, receipt: null }
    return {
      revision,
      receipt: {
        revision,
        requestId: row.request,
        noticeId,
        choices: JSON.parse(row.choices),
        tcString: row.signal,
        recordedAt: row.recorded,
        expiresAt: row.expires,
      },
    }
  }
  return {
    read() {
      return receiptTransaction(db, () => {
        const time = now()
        const head = heads.observe(scope, key, noticeId, time, lifetimeMs)
        return result(head, time)
      })
    },
    current() {
      return receiptTransaction(
        db,
        () => {
          const time = now()
          const head = heads.current(scope, key, time)
          if (head?.notice !== noticeId) return { revision: head?.revision ?? null, receipt: null }
          return result(head, time)
        },
        { readOnly: true }
      )
    },
    commit(candidate) {
      if (
        candidate?.noticeId !== noticeId ||
        typeof candidate.tcString !== 'string' ||
        !candidate.tcString ||
        candidate.tcString.length > 100_000 ||
        !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(candidate.requestId)
      ) {
        throw new Error('Invalid receipt proposal')
      }
      // Synchronous verification is required because the transaction is synchronous.
      if (verify(candidate) !== undefined)
        throw new Error('Receipt verifier must return void or throw')
      const choices = JSON.stringify(candidate.choices)
      return receiptTransaction(db, () => {
        const time = now()
        const head =
          heads.current(scope, key, time) ?? heads.observe(scope, key, noticeId, time, lifetimeMs)
        if (head.notice !== noticeId) throw new Error('Receipt notice conflict')
        const last = head.revision && byRevision.get(scope, key, head.revision)
        if (last?.request === candidate.requestId) {
          if (
            last.previous !== candidate.expectedRevision ||
            last.notice !== noticeId ||
            last.choices !== choices ||
            last.signal !== candidate.tcString ||
            last.expires <= time
          ) {
            throw new Error('Conflicting or expired receipt retry')
          }
        } else {
          if (head.revision !== candidate.expectedRevision)
            throw new Error('Receipt revision conflict')
          const revision = randomUUID()
          db.prepare(
            `INSERT INTO tcf_receipts(scope,subject,notice,revision,previous,request,choices,signal,recorded,expires)
            VALUES(?,?,?,?,?,?,?,?,?,?)`
          ).run(
            scope,
            key,
            noticeId,
            revision,
            candidate.expectedRevision,
            candidate.requestId,
            choices,
            candidate.tcString,
            time,
            time + lifetimeMs
          )
          heads.confirm(scope, key, revision, time + lifetimeMs)
          head.revision = revision
        }
        return result(head, time)
      })
    },
  }
}

// Run on the controller's retention schedule even on days with no traffic.
export function purgeExpiredReceipts(db, time = Date.now()) {
  return receiptTransaction(db, () => {
    new NoticeHeads(db, 'tcf').purge(time)
    // Older installations may still have a legacy index of receipt heads.
    if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='tcf_heads'").get())
      db.prepare(
        'DELETE FROM tcf_heads WHERE revision IN (SELECT revision FROM tcf_receipts WHERE expires <= ?)'
      ).run(time)
    return db.prepare('DELETE FROM tcf_receipts WHERE expires <= ?').run(time)
  })
}
