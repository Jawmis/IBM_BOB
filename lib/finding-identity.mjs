import { createHash } from 'node:crypto'
export const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex')
export function ruleKey(f) {
  if (f.ruleType !== 'DUPLICATE_BILLING') return f.lineItemId ? 'line' : 'invoice'
  if (f.lineItemId) return 'duplicate-line'
  return f.explanation.includes('identical line items') ? 'duplicate-content' : 'duplicate-number'
}
export function fingerprint(f) {
  return hash([f.invoiceId, f.lineItemId ?? null, f.ruleType, f.contractId, ruleKey(f)])
}
export function evidenceHash(f) {
  return hash([f.expectedCents, f.billedCents, f.overchargeCents, f.citedClauseSection, f.citedClauseQuote, f.explanation])
}
