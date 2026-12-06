import assert from 'node:assert/strict'
import { mkdtemp, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'

// With a URL argument, use a disposable container database; otherwise copy the
// local DB into a temporary directory so the developer's data is untouched.
const external = process.argv[2]
const base = external ?? 'http://127.0.0.1:3100'
let child
if (!external) {
  const dir = await mkdtemp(join(tmpdir(), 'ledgerguard-smoke-'))
  await copyFile('prisma/dev.db', join(dir, 'test.db'))
  child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', '3100'], {
    env: { ...process.env, DATABASE_PATH: join(dir, 'test.db'), LLM_PROVIDER: 'mock' }, stdio: 'inherit',
  })
}
async function request(path, options) {
  const response = await fetch(base + path, options)
  const json = await response.json()
  assert.ok(response.ok, JSON.stringify(json))
  return json.data
}
try {
  let ready = false
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base)).ok) { ready = true; break } } catch {}
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  assert.ok(ready, 'Server did not start')
  const seeded = await request('/api/demo/seed', { method: 'POST' })
  assert.equal(seeded.invoicesLoaded, 51) // 50 base invoices plus the deliberate duplicate
  let dashboard = await request('/api/dashboard')
  assert.ok(dashboard.findings.length >= 10)
  assert.deepEqual(dashboard.kpis, seeded.kpis)
  const finding = dashboard.findings[0]
  const draft = await request(`/api/findings/${finding.id}/dispute`, { method: 'POST' })
  assert.ok(draft.disputeDraft.includes(finding.invoice.invoiceNumber))
  await request(`/api/findings/${finding.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ resolved: true }) })
  dashboard = await request('/api/dashboard')
  assert.equal(dashboard.findings.find(f => f.id === finding.id).resolved, true)
  assert.equal(dashboard.findings.find(f => f.id === finding.id).disputeDraft, draft.disputeDraft)
  const vendor = await request('/api/vendors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'AcmeCloud smoke' }) })
  const contract = new FormData()
  contract.set('vendorId', vendor.id)
  contract.set('file', new File(['AcmeCloud rate agreement. Section 3.1: t3.small capped at $18 per hour.'], 'contract.txt'))
  await request('/api/contracts', { method: 'POST', body: contract })
  const csv = 'invoiceNumber,invoiceDate,billingPeriod,subtotalCents,totalCents,skuOrRole,description,quantity,unitPriceCents,lineTotalCents\nSMOKE-1,2024-11-30,2024-11,2000,2000,t3.small,Compute,1,2000,2000'
  const upload = new FormData(); upload.set('vendorId', vendor.id); upload.set('file', new File([csv], 'invoice.csv'))
  const result = await request('/api/invoices', { method: 'POST', body: upload })
  assert.equal(result.created, 1)
  const before = await request('/api/dashboard')
  const bad = new FormData(); bad.set('vendorId', vendor.id)
  bad.append('file', new File([csv], 'valid.csv')); bad.append('file', new File(['bad'], 'unsupported.exe'))
  assert.equal((await fetch(base + '/api/invoices', { method: 'POST', body: bad })).status, 400)
  assert.deepEqual((await request('/api/dashboard')).kpis, before.kpis, 'Failed batch changed persisted data')
  assert.ok(before.findings.some(f => f.invoice.vendor.id === vendor.id), 'Expected rate finding on uploaded invoice')
  const replacement = new FormData(); replacement.set('vendorId', vendor.id)
  replacement.set('vendorHint', 'FreightCo') // different mock rule card, no matching compute cap
  replacement.set('file', new File(['Replacement agreement'], 'replacement.txt'))
  await request('/api/contracts', { method: 'POST', body: replacement })
  assert.equal((await request('/api/dashboard')).findings.filter(f => f.invoice.vendor.id === vendor.id).length, 0, 'Clean re-audit retained stale findings')
  console.log('PASS: seed, live dashboard, dispute persistence, resolution, vendor, contract, CSV upload, failed-batch rollback')
} finally { child?.kill('SIGTERM') }
