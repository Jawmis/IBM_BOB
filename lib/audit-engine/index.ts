import { ExtractedRulesSchema, type AuditInvoice, type AuditContract, type AuditFindingInput } from '@/lib/types'
import { checkRateCap } from './rules/rate-cap'
import { checkVolumeDiscount } from './rules/volume-discount'
import { checkDuplicate } from './rules/duplicate'
import { checkUnauthorizedFee } from './rules/unauthorized-fee'
import { checkLineMath, checkInvoiceSubtotalMath } from './rules/line-math'

/**
 * runAudit
 *
 * Pure orchestrator — zero DB calls, zero LLM calls.
 * Returns an array of AuditFindingInput objects ready for Prisma createMany.
 *
 * @param invoice                        The invoice being audited (with line items)
 * @param contract                        The vendor contract (with extractedRulesJson)
 * @param allVendorInvoicesInPeriod       All invoices for this vendor in the same billingPeriod,
 *                                        including the current invoice (used for volume discount + duplicate checks)
 */
export function runAudit(
  invoice: AuditInvoice,
  contract: AuditContract,
  allVendorInvoicesInPeriod: AuditInvoice[]
): AuditFindingInput[] {
  const findings: AuditFindingInput[] = []

  // Parse extracted rules from contract (may be null for unprocessed contracts)
  if (!contract.extractedRulesJson) return []

  let rules
  try {
    rules = ExtractedRulesSchema.parse(JSON.parse(contract.extractedRulesJson))
  } catch {
    // Corrupted or unparseable rules — skip audit rather than crash
    return []
  }

  const { rateCards, volumeDiscounts, allowedFees } = rules

  // ----- Per-line-item checks -----
  for (const lineItem of invoice.lineItems) {
    // 1. Rate cap check
    const rateFinding = checkRateCap(lineItem, rateCards, contract.id)
    if (rateFinding) findings.push(rateFinding)

    // 4. Unauthorized fee check
    const feeFinding = checkUnauthorizedFee(lineItem, allowedFees, contract.id)
    if (feeFinding) findings.push(feeFinding)

    // 5a. Individual line item math check
    const mathFindings = checkLineMath(lineItem, invoice, contract.id)
    findings.push(...mathFindings)
  }

  // 5b. Invoice subtotal math check (once per invoice)
  const subtotalFinding = checkInvoiceSubtotalMath(invoice, contract.id)
  if (subtotalFinding) findings.push(subtotalFinding)

  // 2. Volume discount check
  const vendorMonthlySpendCents = allVendorInvoicesInPeriod.reduce(
    (sum, inv) => sum + inv.subtotalCents,
    0
  )
  const volumeFinding = checkVolumeDiscount(
    invoice,
    vendorMonthlySpendCents,
    volumeDiscounts,
    contract.id
  )
  if (volumeFinding) findings.push(volumeFinding)

  // 3. Duplicate billing checks
  const duplicateFindings = checkDuplicate(
    invoice,
    allVendorInvoicesInPeriod,
    contract.id
  )
  findings.push(...duplicateFindings)

  return findings
}
