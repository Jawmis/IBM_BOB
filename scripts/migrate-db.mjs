import { createRequire } from 'node:module'
import { readFileSync, mkdirSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fingerprint, evidenceHash, ruleKey } from '../lib/finding-identity.mjs'

const requireModule = createRequire(import.meta.url)
const adapterRequire = createRequire(requireModule.resolve('@prisma/adapter-better-sqlite3'))
const Database = adapterRequire('better-sqlite3')
export async function migrate(databasePath) {
  mkdirSync(dirname(databasePath), { recursive: true })
  const db = new Database(databasePath)
  db.pragma('busy_timeout = 10000')
  db.pragma('journal_mode = WAL')
  const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='Vendor'").get()
  if (!exists) {
    const sql = existsSync('schema.sql') ? readFileSync('schema.sql', 'utf8') : execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'diff', '--from-empty', '--to-schema', 'prisma/schema.prisma', '--script', '--config', 'prisma7.config.ts'], { encoding: 'utf8' })
    db.exec(sql)
  } else if (!db.prepare('PRAGMA table_info(AuditFinding)').all().some(c => c.name === 'fingerprint')) {
    const backup = `${databasePath}.backup-${Date.now()}`
    await db.backup(backup)
    console.log(`Database backup: ${backup}`)
    db.pragma('foreign_keys = OFF')
    db.transaction(() => {
      db.exec(readFileSync('prisma/migrations/202612070001_workspace/migration.sql', 'utf8'))
      db.exec('UPDATE Contract SET effectiveFrom = effectiveDate, effectiveTo = expiryDate; UPDATE Invoice SET billingDate = invoiceDate;')
      const update = db.prepare('UPDATE AuditFinding SET fingerprint=?, ruleKey=?, evidenceHash=?, status=?, resolvedAt=? WHERE id=?')
      const saveDraft = db.prepare('INSERT INTO DisputeDraftVersion (id,findingId,content,evidenceHash,actorId,createdAt) VALUES (?,?,?,?,?,?)')
      for (const f of db.prepare('SELECT * FROM AuditFinding').all()) {
        update.run(fingerprint(f), ruleKey(f), evidenceHash(f), f.resolved ? 'DISMISSED' : 'FLAGGED', f.resolved ? f.createdAt : null, f.id)
        if (f.disputeDraft) saveDraft.run(`legacy-${f.id}`, f.id, f.disputeDraft, evidenceHash(f), 'legacy-import', f.createdAt)
      }
      if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Migration foreign key verification failed')
    })()
    db.pragma('foreign_keys = ON')
  }
  if (!db.prepare('PRAGMA table_info(Vendor)').all().some(c => c.name === 'auditRevision')) db.exec('ALTER TABLE Vendor ADD COLUMN auditRevision INTEGER NOT NULL DEFAULT 0')
  db.close()
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await migrate(process.env.DATABASE_PATH ?? resolve('prisma/dev.db'))
}
