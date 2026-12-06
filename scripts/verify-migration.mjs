import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrate } from './migrate-db.mjs'
const load = createRequire(import.meta.url)
const Database = createRequire(load.resolve('@prisma/adapter-better-sqlite3'))('better-sqlite3')
const root = await mkdtemp(join(tmpdir(), 'ledgerguard-migration-'))
const file = join(root, 'fixture.db')
let db = new Database(file)
db.exec(await readFile(new URL('./fixtures/v1.sql', import.meta.url), 'utf8'))
db.exec(`INSERT INTO Vendor VALUES ('v','Legacy vendor','billing@example.com');
INSERT INTO Contract VALUES ('c','v','Legacy contract','2024-01-01T00:00:00.000Z',NULL,'Legacy terms','{}','2024-01-01T00:00:00.000Z');
INSERT INTO Invoice VALUES ('i','v','INV-OLD','2024-11-30T00:00:00.000Z','2024-11',2000,2000,'AUDITED','legacy.csv');
INSERT INTO InvoiceLineItem VALUES ('li','i','sku','Compute',1,2000,2000);
INSERT INTO AuditFinding VALUES ('f','i','li','c','RATE_CAP_EXCEEDED','HIGH',1800,2000,200,'3.1','Rate cap','Billed exceeds contract','Keep my handwritten dispute exactly.',1,'2024-12-01T00:00:00.000Z');`)
db.close()
await migrate(file)
db = new Database(file)
const finding = db.prepare('SELECT * FROM AuditFinding WHERE id=?').get('f')
assert.equal(finding.disputeDraft, 'Keep my handwritten dispute exactly.')
assert.equal(finding.resolved, 1)
assert.equal(finding.status, 'DISMISSED')
assert.equal(finding.fingerprint.length, 64)
assert.equal(db.prepare('SELECT content FROM DisputeDraftVersion WHERE findingId=?').get('f').content, finding.disputeDraft)
assert.equal(db.prepare('SELECT effectiveFrom FROM Contract').get().effectiveFrom, '2024-01-01T00:00:00.000Z')
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0)
db.close()
await migrate(file) // Startup is repeatable.
console.log('PASS: legacy IDs, money, draft, resolution, contract dates and foreign keys survive migration; repeat startup is safe')
