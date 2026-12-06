import type { AuditLineItem, AuditFindingInput } from '@/lib/types'

// Keywords that identify a line item as a fee/surcharge
const FEE_KEYWORDS = ['fee', 'surcharge', 'charge', 'penalty', 'levy', 'assessment']

/**
 * UNAUTHORIZED_FEE
 * Returns a finding if a line item appears to be a fee/surcharge
 * that is not listed in the contract's approved fee list.
 */
export function checkUnauthorizedFee(
  lineItem: AuditLineItem,
  allowedFees: string[],
  contractId: string
): AuditFindingInput | null {
  const descLower = lineItem.description.toLowerCase()
  const isFeeItem = FEE_KEYWORDS.some((kw) => descLower.includes(kw))
  if (!isFeeItem) return null

  // Check if any allowed fee entry is a substring of the description
  const isAllowed = allowedFees.some((fee) =>
    descLower.includes(fee.toLowerCase())
  )
  if (isAllowed) return null

  return {
    invoiceId: lineItem.invoiceId,
    lineItemId: lineItem.id,
    contractId,
    ruleType: 'UNAUTHORIZED_FEE',
    severity: 'MEDIUM',
    expectedCents: 0,
    billedCents: lineItem.lineTotalCents,
    overchargeCents: lineItem.lineTotalCents,
    citedClauseSection: 'N/A',
    citedClauseQuote: 'No matching approved fee found in contract.',
    explanation: `Line item "${lineItem.description}" appears to be a fee/surcharge not listed in the contract's approved fee schedule.`,
    disputeDraft: null,
    resolved: false,
  }
}
