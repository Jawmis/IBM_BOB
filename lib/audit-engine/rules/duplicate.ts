import type { AuditInvoice, AuditLineItem, AuditFindingInput } from '@/lib/types'

/**
 * Compute a canonical, order-independent signature for an invoice's line items.
 * Two invoices with the same vendor + billingPeriod + identical line-item signatures
 * are considered duplicates regardless of their subtotal.
 *
 * Each line item contributes a string: "skuOrRole:quantity:unitPriceCents".
 * The array is sorted before joining so line-item order doesn't matter.
 */
function lineItemSignature(invoice: AuditInvoice): string {
  return invoice.lineItems
    .map((li) => `${li.skuOrRole}:${li.quantity}:${li.unitPriceCents}`)
    .sort()
    .join('|')
}

/**
 * DUPLICATE_BILLING
 * Detects:
 *   1. Duplicate invoice numbers for the same vendor in the same billing period.
 *   2. Same vendor + billingPeriod + identical sorted line-item signatures across
 *      multiple invoice numbers (content duplicate, not just subtotal match).
 *   3. Duplicate line items within a single invoice
 *      (identical skuOrRole + quantity + unitPriceCents).
 */
export function checkDuplicate(
  invoice: AuditInvoice,
  allVendorInvoicesInPeriod: AuditInvoice[],
  contractId: string
): AuditFindingInput[] {
  const findings: AuditFindingInput[] = []

  // 1. Duplicate invoice number
  const sameNumber = allVendorInvoicesInPeriod.filter(
    (inv) => inv.invoiceNumber === invoice.invoiceNumber && inv.id !== invoice.id
  )
  if (sameNumber.length > 0) {
    findings.push({
      invoiceId: invoice.id,
      lineItemId: null,
      contractId,
      ruleType: 'DUPLICATE_BILLING',
      severity: 'HIGH',
      expectedCents: 0,
      billedCents: invoice.totalCents,
      overchargeCents: invoice.totalCents,
      citedClauseSection: null,
      citedClauseQuote: null,
      explanation: `Invoice number "${invoice.invoiceNumber}" appears on multiple invoices for the same vendor in period "${invoice.billingPeriod}".`,
      disputeDraft: null,
      resolved: false,
    })
  }

  // 2. Same billingPeriod + identical line-item signatures (different invoice number)
  // Requires the other invoice to have the SAME set of SKUs, quantities, and unit prices.
  // A matching subtotal alone is NOT sufficient — the line items must match exactly.
  const thisSignature = lineItemSignature(invoice)
  const contentDuplicates = allVendorInvoicesInPeriod.filter(
    (inv) =>
      inv.id !== invoice.id &&
      inv.invoiceNumber !== invoice.invoiceNumber &&
      inv.billingPeriod === invoice.billingPeriod &&
      lineItemSignature(inv) === thisSignature
  )
  if (contentDuplicates.length > 0) {
    findings.push({
      invoiceId: invoice.id,
      lineItemId: null,
      contractId,
      ruleType: 'DUPLICATE_BILLING',
      severity: 'HIGH',
      expectedCents: 0,
      billedCents: invoice.totalCents,
      overchargeCents: invoice.totalCents,
      citedClauseSection: null,
      citedClauseQuote: null,
      explanation:
        `Invoice "${invoice.invoiceNumber}" has identical line items (same SKUs, quantities, and unit prices) ` +
        `as invoice(s): ${contentDuplicates.map((i) => i.invoiceNumber).join(', ')} in period "${invoice.billingPeriod}".`,
      disputeDraft: null,
      resolved: false,
    })
  }

  // 3. Duplicate line items within this invoice
  const seen = new Map<string, AuditLineItem>()
  for (const item of invoice.lineItems) {
    const key = `${item.skuOrRole}|${item.quantity}|${item.unitPriceCents}`
    if (seen.has(key)) {
      const original = seen.get(key)!
      findings.push({
        invoiceId: invoice.id,
        lineItemId: item.id,
        contractId,
        ruleType: 'DUPLICATE_BILLING',
        severity: 'MEDIUM',
        expectedCents: 0,
        billedCents: item.lineTotalCents,
        overchargeCents: item.lineTotalCents,
        citedClauseSection: null,
        citedClauseQuote: null,
        explanation:
          `Line item "${item.description}" (${item.skuOrRole}, qty ${item.quantity} @ ${item.unitPriceCents}¢) ` +
          `is a duplicate of line item id "${original.id}" within the same invoice.`,
        disputeDraft: null,
        resolved: false,
      })
    } else {
      seen.set(key, item)
    }
  }

  return findings
}
