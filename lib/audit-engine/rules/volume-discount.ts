import type { AuditInvoice, AuditFindingInput, VolumeDiscount } from '@/lib/types'

/**
 * UNAPPLIED_VOLUME_DISCOUNT
 * Returns a finding if the vendor's monthly spend crosses a discount threshold
 * but the invoice total does not reflect the required discount.
 *
 * @param invoice         The invoice being audited
 * @param vendorMonthlySpendCents  Total spend for this vendor in this billing period
 *                                 (sum of all invoice totalCents in the same billingPeriod,
 *                                  INCLUDING this invoice)
 * @param volumeDiscounts  Discount tiers from the extracted contract rules
 */
export function checkVolumeDiscount(
  invoice: AuditInvoice,
  vendorMonthlySpendCents: number,
  volumeDiscounts: VolumeDiscount[],
  contractId: string
): AuditFindingInput | null {
  if (volumeDiscounts.length === 0) return null

  // Find the highest tier the vendor qualifies for
  const qualifyingTiers = volumeDiscounts.filter(
    (tier) => vendorMonthlySpendCents >= tier.minMonthlySpendCents
  )
  if (qualifyingTiers.length === 0) return null

  // Pick the tier with the highest discount
  const bestTier = qualifyingTiers.reduce((best, tier) =>
    tier.discountPercent > best.discountPercent ? tier : best
  )

  const expectedCents = Math.round(
    invoice.subtotalCents * (1 - bestTier.discountPercent / 100)
  )

  if (invoice.totalCents <= expectedCents) return null

  const overchargeCents = invoice.totalCents - expectedCents

  return {
    invoiceId: invoice.id,
    lineItemId: null,
    contractId,
    ruleType: 'UNAPPLIED_VOLUME_DISCOUNT',
    severity: 'HIGH',
    expectedCents,
    billedCents: invoice.totalCents,
    overchargeCents,
    citedClauseSection: bestTier.clauseSection,
    citedClauseQuote: bestTier.clauseQuote,
    explanation:
      `Monthly spend of ${vendorMonthlySpendCents}¢ qualifies for ` +
      `${bestTier.discountPercent}% volume discount (threshold: ${bestTier.minMonthlySpendCents}¢). ` +
      `Expected invoice total: ${expectedCents}¢, billed: ${invoice.totalCents}¢.`,
    disputeDraft: null,
    resolved: false,
  }
}
