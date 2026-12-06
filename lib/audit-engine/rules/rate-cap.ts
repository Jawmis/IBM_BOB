import type { AuditLineItem, AuditFindingInput, RateCard } from '@/lib/types'

/**
 * RATE_CAP_EXCEEDED
 * Returns a finding if the line item's unit price exceeds the contracted rate card cap.
 * Overcharge = (billedUnitPrice - capUnitPrice) * quantity, rounded to nearest cent.
 */
export function checkRateCap(
  lineItem: AuditLineItem,
  rateCards: RateCard[],
  contractId: string
): AuditFindingInput | null {
  const card = rateCards.find(
    (rc) => rc.roleOrSku.toLowerCase() === lineItem.skuOrRole.toLowerCase()
  )
  if (!card) return null
  if (lineItem.unitPriceCents <= card.maxUnitPriceCents) return null

  const overchargeCents = Math.round(
    (lineItem.unitPriceCents - card.maxUnitPriceCents) * lineItem.quantity
  )

  return {
    invoiceId: lineItem.invoiceId,
    lineItemId: lineItem.id,
    contractId,
    ruleType: 'RATE_CAP_EXCEEDED',
    severity: 'HIGH',
    expectedCents: Math.round(card.maxUnitPriceCents * lineItem.quantity),
    billedCents: lineItem.lineTotalCents,
    overchargeCents,
    citedClauseSection: card.clauseSection,
    citedClauseQuote: card.clauseQuote,
    explanation: `Billed unit price of ${lineItem.unitPriceCents}¢ exceeds contracted cap of ${card.maxUnitPriceCents}¢ for "${lineItem.skuOrRole}" (${card.unit}).`,
    disputeDraft: null,
    resolved: false,
  }
}
