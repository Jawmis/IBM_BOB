import type { AuditInvoice, AuditLineItem, AuditFindingInput } from '@/lib/types'

/**
 * LINE_MATH_MISMATCH
 * Checks two things:
 *   a) quantity * unitPriceCents !== lineTotalCents for a line item
 *   b) sum of all lineTotalCents !== invoice.subtotalCents
 *
 * Returns findings for every violation found.
 */
export function checkLineMath(
  lineItem: AuditLineItem,
  invoice: AuditInvoice,
  contractId: string
): AuditFindingInput[] {
  const findings: AuditFindingInput[] = []

  // Check a: individual line item math
  const expectedLineTotal = Math.round(lineItem.quantity * lineItem.unitPriceCents)
  if (expectedLineTotal !== lineItem.lineTotalCents) {
    const overchargeCents = Math.max(0, lineItem.lineTotalCents - expectedLineTotal)
    findings.push({
      invoiceId: invoice.id,
      lineItemId: lineItem.id,
      contractId,
      ruleType: 'LINE_MATH_MISMATCH',
      severity: 'HIGH',
      expectedCents: expectedLineTotal,
      billedCents: lineItem.lineTotalCents,
      overchargeCents,
      citedClauseSection: null,
      citedClauseQuote: null,
      explanation:
        `Line item math error: ${lineItem.quantity} × ${lineItem.unitPriceCents}¢ = ${expectedLineTotal}¢ ` +
        `but line total is listed as ${lineItem.lineTotalCents}¢ (difference: ${lineItem.lineTotalCents - expectedLineTotal}¢).`,
      disputeDraft: null,
      resolved: false,
    })
  }

  return findings
}

/**
 * Checks whether the sum of all line item totals matches the invoice subtotal.
 * Call once per invoice (not per line item).
 */
export function checkInvoiceSubtotalMath(
  invoice: AuditInvoice,
  contractId: string
): AuditFindingInput | null {
  const sumOfLines = invoice.lineItems.reduce(
    (sum, item) => sum + item.lineTotalCents,
    0
  )
  if (sumOfLines === invoice.subtotalCents) return null

  const overchargeCents = Math.max(0, invoice.subtotalCents - sumOfLines)

  return {
    invoiceId: invoice.id,
    lineItemId: null,
    contractId,
    ruleType: 'LINE_MATH_MISMATCH',
    severity: 'HIGH',
    expectedCents: sumOfLines,
    billedCents: invoice.subtotalCents,
    overchargeCents,
    citedClauseSection: null,
    citedClauseQuote: null,
    explanation:
      `Invoice subtotal math error: sum of line item totals is ${sumOfLines}¢ ` +
      `but invoice subtotal is listed as ${invoice.subtotalCents}¢ (difference: ${invoice.subtotalCents - sumOfLines}¢).`,
    disputeDraft: null,
    resolved: false,
  }
}
