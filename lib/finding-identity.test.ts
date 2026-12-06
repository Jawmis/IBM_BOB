import { describe, it, expect } from 'vitest'
import { fingerprint, evidenceHash } from './finding-identity.mjs'
const base = { invoiceId: 'inv', lineItemId: null, ruleType: 'DUPLICATE_BILLING', contractId: 'contract', explanation: 'Invoice number repeats.', expectedCents: 0, billedCents: 100, overchargeCents: 100, citedClauseSection: null, citedClauseQuote: null }
describe('stable financial finding identity', () => {
  it('keeps the case identity when amounts change but marks evidence differently', () => {
    const revised = { ...base, billedCents: 200, overchargeCents: 200 }
    expect(fingerprint(base)).toBe(fingerprint(revised))
    expect(evidenceHash(base)).not.toBe(evidenceHash(revised))
  })
  it('separates invoice-level duplicate sub-rules', () => {
    expect(fingerprint(base)).not.toBe(fingerprint({ ...base, explanation: 'Invoice has identical line items to a sibling.' }))
  })
  it('separates different invoices, line items and contracts', () => {
    for (const patch of [{invoiceId:'other'},{lineItemId:'line'},{contractId:'other'}]) expect(fingerprint(base)).not.toBe(fingerprint({...base,...patch}))
  })
})
