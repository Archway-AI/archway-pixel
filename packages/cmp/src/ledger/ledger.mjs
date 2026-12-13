import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { NoticeHeads, receiptTransaction } from '../notice-head.mjs'
import { permissionsFor } from '../decisions.mjs'
import { allowedChoice, emptyChoice, isValidChoice } from '../ui/choices.mjs'

// Each decision and its preference key live for 180 days (#395's pilot choice).
export const retentionDays = 180
export const lifetime = retentionDays * 86_400_000

export class DecisionError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const digest = (value) => createHash('sha256').update(value).digest('hex')
function serialized(choice) {
  return JSON.stringify(
    Object.fromEntries(
      Object.keys(choice)
        .sort()
        .map((key) => [key, choice[key]])
    )
  )
}

// SQLite is a local demonstration store. Production persistence belongs to
// the control plane; the API and tests here define transaction semantics.
export class Ledger {
  constructor(path = ':memory:', now = Date.now) {
    this.db = new DatabaseSync(path)
    this.now = now
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS notice (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS receipt (
        seq INTEGER PRIMARY KEY, tenant TEXT NOT NULL, subject TEXT NOT NULL,
        id TEXT NOT NULL UNIQUE, request TEXT NOT NULL, notice TEXT NOT NULL REFERENCES notice(id),
        action TEXT NOT NULL, choice TEXT NOT NULL, gpc INTEGER NOT NULL, time INTEGER NOT NULL,
        expires INTEGER NOT NULL, UNIQUE(tenant, subject, request)
      );
      CREATE TABLE IF NOT EXISTS gpc_objection (
        tenant TEXT NOT NULL, subject TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(tenant,subject)
      );
      CREATE TABLE IF NOT EXISTS receipt_submission (
        id TEXT PRIMARY KEY REFERENCES receipt(id) ON DELETE CASCADE,
        epoch TEXT NOT NULL, previous TEXT, held INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS receipt_latest ON receipt(tenant,subject,seq DESC);
      CREATE INDEX IF NOT EXISTS receipt_expiration ON receipt(expires);
    `)
    this.heads = new NoticeHeads(this.db, 'demo')
    this.purge()
  }

  purge() {
    this.heads.purge(this.now())
    this.db.prepare('DELETE FROM gpc_objection WHERE expires <= ?').run(this.now())
    this.db.prepare('DELETE FROM receipt WHERE expires <= ?').run(this.now())
  }

  latest(profile, subject) {
    return this.db
      .prepare('SELECT * FROM receipt WHERE tenant=? AND subject=? ORDER BY seq DESC LIMIT 1')
      .get(profile.tenant, digest(subject))
  }

  rememberGpc(tenant, key, time) {
    this.db
      .prepare(
        `INSERT INTO gpc_objection VALUES(?,?,?)
      ON CONFLICT(tenant,subject) DO UPDATE SET expires=excluded.expires`
      )
      .run(tenant, key, time + lifetime)
  }

  hasGpc(tenant, key, time) {
    return Boolean(
      this.db
        .prepare('SELECT 1 FROM gpc_objection WHERE tenant=? AND subject=? AND expires>?')
        .get(tenant, key, time)
    )
  }

  visit(profile, key, time) {
    this.db
      .prepare('INSERT OR IGNORE INTO notice VALUES (?,?)')
      .run(profile.noticeId, profile.snapshot)
    return this.heads.observe(profile.tenant, key, profile.noticeId, time, lifetime)
  }

  decision(profile, key, head, time, forDispatch = false) {
    const row = this.db
      .prepare(
        `SELECT r.*,s.epoch,s.held FROM receipt r
      LEFT JOIN receipt_submission s USING(id) WHERE tenant=? AND subject=?
      ORDER BY seq DESC LIMIT 1`
      )
      .get(profile.tenant, key)
    if (forDispatch && row?.held) return null
    const live = row && row.expires > time
    const active =
      live && row.epoch === head.epoch && row.notice === head.notice && row.id === head.revision
        ? row
        : null
    // A refusal can outlive a notice change. Its choices cannot authorize any
    // processing; mixed selections require another decision under the new notice.
    const refused = live && row.choice === serialized(emptyChoice())
    const choice = active ? JSON.parse(active.choice) : refused ? emptyChoice() : null
    const gpcActive = this.hasGpc(profile.tenant, key, time) || Boolean(live && row.gpc)
    return {
      tenant: profile.tenant,
      policy: profile.policy,
      noticeId: profile.noticeId,
      revision: head.revision,
      receiptId: active && !active.held ? active.id : null,
      lastRequestId: active || refused ? row.request : null,
      choice,
      expiresAt: active?.expires ?? 0,
      gpcActive,
      requiresConfirmation: Boolean(active?.held),
      permissions: permissionsFor(
        profile.rules,
        profile.notice.vendors,
        active && !active.held ? choice : null,
        gpcActive
      ),
    }
  }

  state(profile, subject, gpc, { pending = [], noticeUnavailable = false } = {}) {
    return receiptTransaction(this.db, () => {
      this.purge()
      const time = this.now()
      const key = digest(subject)
      if (gpc === true) this.rememberGpc(profile.tenant, key, time)
      const head = this.visit(profile, key, time)
      if ((pending.length || noticeUnavailable) && head.revision) {
        // A single marker for the already acknowledged operation can be cleared by its tab.
        // Any other pending operation fences this revision in the same transaction as the visit.
        this.db
          .prepare(
            `UPDATE receipt_submission SET held=1 WHERE id=? AND epoch=?
          AND id IN (SELECT id FROM receipt WHERE id=? AND request IS NOT ?)`
          )
          .run(
            head.revision,
            head.epoch,
            head.revision,
            !noticeUnavailable && pending.length === 1 ? pending[0] : null
          )
      }
      return this.decision(profile, key, head, time)
    })
  }

  dispatchState(tenant, subject, resolveProfile) {
    // Bind all reads to one SQLite snapshot. No visit, IP or geolocation of
    // the worker is involved. A removed or updated policy requires a new visit.
    return receiptTransaction(
      this.db,
      () => {
        const time = this.now()
        const key = digest(subject)
        const head = this.heads.current(tenant, key, time)
        const archive =
          head && this.db.prepare('SELECT snapshot FROM notice WHERE id=?').get(head.notice)
        const policy =
          archive && digest(archive.snapshot) === head.notice && JSON.parse(archive.snapshot).policy
        const profile = policy && resolveProfile(tenant, policy.id)
        const matches =
          profile &&
          profile.tenant === tenant &&
          profile.policy?.id === policy.id &&
          profile.policy.version === policy.version &&
          profile.noticeId === head.notice
        return matches ? this.decision(profile, key, head, time, true) : null
      },
      { readOnly: true }
    )
  }

  save(profile, subject, gpc, input) {
    if (!input || !uuid.test(input.requestId) || input.noticeId !== profile.noticeId)
      throw new DecisionError(409, 'Refresh the notice before saving.')
    const { action, choice } = input
    if (
      !['accept', 'reject', 'save', 'withdraw'].includes(action) ||
      !isValidChoice(profile.notice, choice)
    )
      throw new DecisionError(400, 'Invalid privacy choice.')
    const payload = serialized(choice)
    if (
      (action === 'accept' && payload !== serialized(allowedChoice(profile.notice))) ||
      (['reject', 'withdraw'].includes(action) && payload !== serialized(emptyChoice()))
    )
      throw new DecisionError(400, 'The action and selection disagree.')
    return receiptTransaction(this.db, () => {
      const key = digest(subject)
      const time = this.now()
      const head = this.heads.current(profile.tenant, key, time) ?? this.visit(profile, key, time)
      if (head.notice !== profile.noticeId)
        throw new DecisionError(409, 'Preferences changed. Review the latest notice.')
      if (gpc === true) this.rememberGpc(profile.tenant, key, time)
      const old = this.db
        .prepare(
          `SELECT r.*,s.epoch,s.previous FROM receipt r
        LEFT JOIN receipt_submission s USING(id) WHERE tenant=? AND subject=? AND request=?`
        )
        .get(profile.tenant, key, input.requestId)
      if (old) {
        if (
          old.action !== action ||
          old.choice !== payload ||
          old.notice !== profile.noticeId ||
          old.epoch !== head.epoch ||
          old.previous !== input.revision ||
          old.expires <= time
        )
          throw new DecisionError(409, 'The request ID was already used.')
      } else {
        if (head.revision !== input.revision)
          throw new DecisionError(409, 'Preferences changed. Review the latest choice.')
        const id = randomUUID()
        const expires = time + lifetime
        const gpcActive = this.hasGpc(profile.tenant, key, time)
        this.db
          .prepare(
            `INSERT INTO receipt(tenant,subject,id,request,notice,action,choice,gpc,time,expires)
          VALUES(?,?,?,?,?,?,?,?,?,?)`
          )
          .run(
            profile.tenant,
            key,
            id,
            input.requestId,
            profile.noticeId,
            action,
            payload,
            Number(gpcActive),
            time,
            expires
          )
        this.db
          .prepare('INSERT INTO receipt_submission(id,epoch,previous) VALUES(?,?,?)')
          .run(id, head.epoch, input.revision)
        this.heads.confirm(profile.tenant, key, id, expires)
        head.revision = id
      }
      return this.decision(profile, key, head, time)
    })
  }
  close() {
    this.db.close()
  }
}
