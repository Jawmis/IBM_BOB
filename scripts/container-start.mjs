import { createRequire } from 'node:module'
import { readFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const databasePath = process.env.DATABASE_PATH
const require = createRequire(import.meta.url)
const adapterRequire = createRequire(require.resolve('@prisma/adapter-better-sqlite3'))
const Database = adapterRequire('better-sqlite3')
if (!databasePath) throw new Error('DATABASE_PATH is required')
mkdirSync(dirname(databasePath), { recursive: true })
const db = new Database(databasePath)
db.pragma('journal_mode = WAL')
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='Vendor'").get()
if (!tables) {
  db.transaction(() => db.exec(readFileSync('schema.sql', 'utf8')))()
}
db.close()
await import('./server.js')
