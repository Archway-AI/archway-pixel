import { randomUUID } from 'node:crypto'

export function receiptTransaction(db, operation, { readOnly = false } = {}) {
  db.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE')
  try {
    const result = operation()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

// Both receipt stores use a tenant-scoped current notice. Only a trusted visit
// may change it. A read by a delivery worker must never move this pointer.
export class NoticeHeads {
  constructor(db, store) {
    this.db = db
    this.store = store
    db.exec(`CREATE TABLE IF NOT EXISTS consent_notice_head (
      store TEXT NOT NULL, scope TEXT NOT NULL, subject TEXT NOT NULL, notice TEXT NOT NULL,
      epoch TEXT NOT NULL, revision TEXT, expires INTEGER NOT NULL,
      PRIMARY KEY(store,scope,subject)
    )`)
  }

  current(scope, subject, time) {
    return this.db
      .prepare(
        'SELECT * FROM consent_notice_head WHERE store=? AND scope=? AND subject=? AND expires>?'
      )
      .get(this.store, scope, subject, time)
  }

  // Call in the same write transaction as the receipt operation. First use
  // retains its null revision. A transition fences even an unanswered notice.
  observe(scope, subject, notice, time, lifetime) {
    const current = this.current(scope, subject, time)
    if (current?.notice === notice) return current
    const epoch = randomUUID()
    const revision = current ? epoch : null
    this.db
      .prepare(
        `INSERT INTO consent_notice_head VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(store,scope,subject) DO UPDATE SET notice=excluded.notice,
      epoch=excluded.epoch, revision=excluded.revision, expires=excluded.expires`
      )
      .run(this.store, scope, subject, notice, epoch, revision, time + lifetime)
    return { notice, epoch, revision }
  }

  confirm(scope, subject, revision, expires) {
    this.db
      .prepare(
        'UPDATE consent_notice_head SET revision=?, expires=? WHERE store=? AND scope=? AND subject=?'
      )
      .run(revision, expires, this.store, scope, subject)
  }

  purge(time) {
    this.db
      .prepare('DELETE FROM consent_notice_head WHERE store=? AND expires<=?')
      .run(this.store, time)
  }
}
