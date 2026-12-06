/**
 * Benchmark precision/recall test.
 *
 * Verifies that the audit engine:
 *   - Catches 100% of the 10 planted errors (100% recall)
 *   - Produces 0 false positives on 40 clean invoices (100% precision)
 *   - Total overcharge sum matches expected_leakage.json
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import { seedBenchmark } from './seed-benchmark'
import { runAudit } from '../lib/audit-engine/index'
import type { AuditInvoice } from '../lib/types'

// Load ground truth
const EXPECTED = JSON.parse(
  readFileSync(path.resolve(process.cwd(), 'data/expected_leakage.json'), 'utf-8')
) as {
  totalOverchargeCents: number
  findings: Array<{ invoiceNumber: string; ruleType: string; overchargeCents: number }>
}

// Invoice numbers that contain planted errors
const ERROR_INVOICE_NUMBERS = new Set(
  EXPECTED.findings.map((f) => f.invoiceNumber)
)

describe('Benchmark: 50-invoice precision/recall test', () => {
  const { invoices, contracts, contractsByVendorId } = seedBenchmark()

  // Run audit on every invoice
  const allFindings = invoices.flatMap((invoice) => {
    const contract = contractsByVendorId.get(invoice.vendorId)
    if (!contract) return []

    // All invoices for this vendor in the same billing period (for volume discount + duplicate checks)
    const siblingsInPeriod = invoices.filter(
      (inv) =>
        inv.vendorId === invoice.vendorId &&
        inv.billingPeriod === invoice.billingPeriod
    )

    return runAudit(invoice, contract, siblingsInPeriod).map((f) => ({
      ...f,
      invoiceNumber: invoice.invoiceNumber,
    }))
  })

  it('catches ALL 10 planted errors (100% recall)', () => {
    // For each planted error, there must be at least one finding with matching invoiceNumber + ruleType
    for (const planted of EXPECTED.findings) {
      const matched = allFindings.find(
        (f) =>
          f.invoiceNumber === planted.invoiceNumber &&
          f.ruleType === planted.ruleType
      )
      expect(
        matched,
        `Missing finding for ${planted.ruleType} on invoice ${planted.invoiceNumber}`
      ).toBeDefined()
    }
  })

  it('produces ZERO false positives on clean invoices (100% precision)', () => {
    const cleanInvoiceNumbers = invoices
      .map((inv) => inv.invoiceNumber)
      .filter((n) => !ERROR_INVOICE_NUMBERS.has(n))

    const falsePositives = allFindings.filter(
      (f) => cleanInvoiceNumbers.includes(f.invoiceNumber)
    )

    expect(
      falsePositives,
      `False positive findings on clean invoices: ${JSON.stringify(falsePositives.map((f) => ({ inv: f.invoiceNumber, rule: f.ruleType })), null, 2)}`
    ).toHaveLength(0)
  })

  it('total overcharge matches expected_leakage.json', () => {
    // Sum overcharges from planted invoices only (one finding per error)
    // We need to match the specific planted finding per invoice+ruleType
    let actualTotal = 0
    for (const planted of EXPECTED.findings) {
      const matched = allFindings.find(
        (f) =>
          f.invoiceNumber === planted.invoiceNumber &&
          f.ruleType === planted.ruleType
      )
      if (matched) {
        actualTotal += matched.overchargeCents
      }
    }
    expect(actualTotal).toBe(EXPECTED.totalOverchargeCents)
  })

  it('reports exactly 10 unique planted findings (one per error invoice+ruleType pair)', () => {
    const plantedFindings = EXPECTED.findings.filter((planted) =>
      allFindings.some(
        (f) =>
          f.invoiceNumber === planted.invoiceNumber &&
          f.ruleType === planted.ruleType
      )
    )
    expect(plantedFindings).toHaveLength(10)
  })
})
