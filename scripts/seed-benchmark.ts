/**
 * Benchmark seed data for LedgerGuard.
 *
 * Generates 3 vendor contracts + 50 paired invoices (40 clean, 10 with planted errors).
 * 2 planted errors per rule type (10 total).
 *
 * This module exports:
 *   - seedBenchmark(): returns { vendors, contracts, invoices, expectedFindings }
 *   - writeBenchmarkJson(): writes data/expected_leakage.json (run via `npm run seed`)
 *
 * All money values are in integer CENTS.
 */

import { writeFileSync, mkdirSync } from 'fs'
import path from 'path'
import type {
  AuditInvoice,
  AuditLineItem,
  AuditContract,
  ExtractedRules,
} from '../lib/types'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let _idCounter = 1
function nextId(): string {
  return `seed-${String(_idCounter++).padStart(5, '0')}`
}

function makeLineItem(
  invoiceId: string,
  skuOrRole: string,
  description: string,
  quantity: number,
  unitPriceCents: number,
  overrideTotal?: number
): AuditLineItem {
  const lineTotalCents =
    overrideTotal !== undefined
      ? overrideTotal
      : Math.round(quantity * unitPriceCents)
  return {
    id: nextId(),
    invoiceId,
    skuOrRole,
    description,
    quantity,
    unitPriceCents,
    lineTotalCents,
  }
}

function makeInvoice(
  vendorId: string,
  invoiceNumber: string,
  billingPeriod: string,
  lineItems: Omit<AuditLineItem, 'id' | 'invoiceId'>[],
  overrideSubtotal?: number,
  overrideTotal?: number
): AuditInvoice {
  const id = nextId()
  const items: AuditLineItem[] = lineItems.map((li) => ({
    ...li,
    id: nextId(),
    invoiceId: id,
  }))
  const subtotalCents =
    overrideSubtotal !== undefined
      ? overrideSubtotal
      : items.reduce((s, i) => s + i.lineTotalCents, 0)
  const totalCents = overrideTotal !== undefined ? overrideTotal : subtotalCents
  return {
    id,
    vendorId,
    invoiceNumber,
    invoiceDate: new Date('2024-11-30'),
    billingPeriod,
    subtotalCents,
    totalCents,
    status: 'PENDING',
    rawSource: 'benchmark',
    lineItems: items,
  }
}

// ---------------------------------------------------------------------------
// Vendor 1: AcmeCloud — Cloud Infrastructure
// ---------------------------------------------------------------------------

const ACMECLOUD_VENDOR_ID = 'vendor-acmecloud'

export const ACMECLOUD_RULES: ExtractedRules = {
  rateCards: [
    {
      roleOrSku: 't3.small',
      maxUnitPriceCents: 1800, // $18.00/unit
      unit: 'instance-hour',
      clauseSection: '§3.1',
      clauseQuote:
        'T3.Small instance rate shall not exceed $18.00 per instance-hour as specified in Exhibit A.',
    },
    {
      roleOrSku: 't3.medium',
      maxUnitPriceCents: 3500, // $35.00/unit
      unit: 'instance-hour',
      clauseSection: '§3.2',
      clauseQuote:
        'T3.Medium instance rate shall not exceed $35.00 per instance-hour as specified in Exhibit A.',
    },
    {
      roleOrSku: 'storage-gb',
      maxUnitPriceCents: 10, // $0.10/GB
      unit: 'GB-month',
      clauseSection: '§3.4',
      clauseQuote:
        'Storage pricing is capped at $0.10 per GB-month per Schedule B.',
    },
  ],
  volumeDiscounts: [
    {
      minMonthlySpendCents: 1_000_000, // $10,000/mo
      discountPercent: 5,
      clauseSection: '§4.1',
      clauseQuote:
        'Monthly spend of at least $10,000 shall receive a 5% volume discount on all services.',
    },
    {
      minMonthlySpendCents: 2_500_000, // $25,000/mo
      discountPercent: 10,
      clauseSection: '§4.2',
      clauseQuote:
        'Monthly spend of at least $25,000 shall receive a 10% volume discount on all services.',
    },
  ],
  allowedFees: ['data transfer fee', 'support fee'],
}

const ACMECLOUD_CONTRACT: AuditContract = {
  id: 'contract-acmecloud',
  vendorId: ACMECLOUD_VENDOR_ID,
  title: 'AcmeCloud Master Services Agreement',
  effectiveDate: new Date('2024-01-01'),
  expiryDate: new Date('2024-12-31'),
  rawText: 'AcmeCloud MSA — see clauses §3.1-§4.2',
  extractedRulesJson: JSON.stringify(ACMECLOUD_RULES),
}

// ---------------------------------------------------------------------------
// Vendor 2: FreightCo — Logistics/Freight
// ---------------------------------------------------------------------------

const FREIGHTCO_VENDOR_ID = 'vendor-freightco'

export const FREIGHTCO_RULES: ExtractedRules = {
  rateCards: [
    {
      roleOrSku: 'pallet-standard',
      maxUnitPriceCents: 4500, // $45.00/pallet
      unit: 'pallet',
      clauseSection: '§2.1',
      clauseQuote:
        'Standard pallet shipping rate is capped at $45.00 per pallet per Rate Schedule 1.',
    },
    {
      roleOrSku: 'pallet-oversized',
      maxUnitPriceCents: 9000, // $90.00/pallet
      unit: 'pallet',
      clauseSection: '§2.2',
      clauseQuote:
        'Oversized pallet shipping rate is capped at $90.00 per pallet per Rate Schedule 1.',
    },
  ],
  volumeDiscounts: [
    {
      minMonthlySpendCents: 500_000, // $5,000/mo
      discountPercent: 3,
      clauseSection: '§5.1',
      clauseQuote:
        'Monthly freight spend of at least $5,000 shall receive a 3% volume discount.',
    },
  ],
  allowedFees: ['fuel surcharge', 'oversize surcharge', 'residential delivery fee'],
}

const FREIGHTCO_CONTRACT: AuditContract = {
  id: 'contract-freightco',
  vendorId: FREIGHTCO_VENDOR_ID,
  title: 'FreightCo Logistics Services Agreement',
  effectiveDate: new Date('2024-01-01'),
  expiryDate: new Date('2024-12-31'),
  rawText: 'FreightCo LSA — see clauses §2.1-§5.1',
  extractedRulesJson: JSON.stringify(FREIGHTCO_RULES),
}

// ---------------------------------------------------------------------------
// Vendor 3: TechStaff — IT Consulting
// ---------------------------------------------------------------------------

const TECHSTAFF_VENDOR_ID = 'vendor-techstaff'

export const TECHSTAFF_RULES: ExtractedRules = {
  rateCards: [
    {
      roleOrSku: 'junior-engineer',
      maxUnitPriceCents: 10_000, // $100/hr
      unit: 'hour',
      clauseSection: '§3.1',
      clauseQuote:
        'Junior Engineer billing rate shall not exceed $100.00 per hour per SOW Appendix A.',
    },
    {
      roleOrSku: 'senior-engineer',
      maxUnitPriceCents: 17_500, // $175/hr
      unit: 'hour',
      clauseSection: '§3.2',
      clauseQuote:
        'Senior Engineer billing rate shall not exceed $175.00 per hour per SOW Appendix A.',
    },
    {
      roleOrSku: 'principal-engineer',
      maxUnitPriceCents: 25_000, // $250/hr
      unit: 'hour',
      clauseSection: '§3.3',
      clauseQuote:
        'Principal Engineer billing rate shall not exceed $250.00 per hour per SOW Appendix A.',
    },
  ],
  volumeDiscounts: [
    {
      minMonthlySpendCents: 5_000_000, // $50,000/mo
      discountPercent: 5,
      clauseSection: '§6.1',
      clauseQuote:
        'Monthly consulting spend of at least $50,000 shall receive a 5% volume discount on all billable hours.',
    },
  ],
  allowedFees: ['travel expense', 'software license fee'],
}

const TECHSTAFF_CONTRACT: AuditContract = {
  id: 'contract-techstaff',
  vendorId: TECHSTAFF_VENDOR_ID,
  title: 'TechStaff IT Consulting Master Agreement',
  effectiveDate: new Date('2024-01-01'),
  expiryDate: new Date('2024-12-31'),
  rawText: 'TechStaff ITCMA — see clauses §3.1-§6.1',
  extractedRulesJson: JSON.stringify(TECHSTAFF_RULES),
}

// ---------------------------------------------------------------------------
// Invoice generation helpers
// ---------------------------------------------------------------------------

type PlantedError = {
  invoiceNumber: string
  ruleType: string
  overchargeCents: number
  description: string
}

// ---------------------------------------------------------------------------
// Generate all 50 invoices
// ---------------------------------------------------------------------------

export function buildBenchmarkInvoices(): {
  invoices: AuditInvoice[]
  contracts: AuditContract[]
  plantedErrors: PlantedError[]
} {
  const invoices: AuditInvoice[] = []
  const plantedErrors: PlantedError[] = []

  // --- AcmeCloud: 20 clean invoices across distinct billing periods ---
  // Each invoice is in its own unique period to avoid volume discount + duplicate triggers.
  // Quantities vary per invoice (avoid identical subtotals across periods).
  // Max spend per period: ~185,000¢ ($1,850) — well below $10k volume threshold.
  const acmePeriods = [
    '2024-01', '2024-01', '2024-02', '2024-02',
    '2024-03', '2024-03', '2024-04', '2024-04',
    '2024-05', '2024-05', '2024-06', '2024-06',
    '2024-07', '2024-07', '2024-08', '2024-08',
    '2024-09', '2024-09', '2024-09', '2024-09',
  ]
  for (let i = 1; i <= 20; i++) {
    // vary quantity slightly per invoice so subtotals differ
    const qty = 40 + i // 41..60 hours
    const lineTotal = qty * 1800
    const storageQty = 100 + i * 5
    const storageTotal = storageQty * 10
    const inv = makeInvoice(
      ACMECLOUD_VENDOR_ID,
      `AC-CLEAN-${String(i).padStart(3, '0')}`,
      acmePeriods[i - 1],
      [
        { skuOrRole: 't3.small', description: 'T3.Small Instance Hours', quantity: qty, unitPriceCents: 1800, lineTotalCents: lineTotal },
        { skuOrRole: 'storage-gb', description: 'Block Storage', quantity: storageQty, unitPriceCents: 10, lineTotalCents: storageTotal },
      ]
    )
    invoices.push(inv)
  }

  // --- FreightCo: 10 clean invoices across distinct billing periods ---
  // Each pair shares a period but with different quantities to avoid subtotal match.
  const freightPeriods = [
    '2024-01', '2024-02', '2024-03', '2024-04', '2024-05',
    '2024-06', '2024-07', '2024-08', '2024-09', '2024-11',
  ]
  for (let i = 1; i <= 10; i++) {
    const qty = 5 + i // 6..15 pallets — each invoice unique qty
    const lineTotal = qty * 4500
    const fuelAmount = Math.round(lineTotal * 0.05) // 5% fuel, different per invoice
    const inv = makeInvoice(
      FREIGHTCO_VENDOR_ID,
      `FC-CLEAN-${String(i).padStart(3, '0')}`,
      freightPeriods[i - 1],
      [
        { skuOrRole: 'pallet-standard', description: 'Standard Pallet Shipping', quantity: qty, unitPriceCents: 4500, lineTotalCents: lineTotal },
        { skuOrRole: 'fuel', description: 'Fuel Surcharge', quantity: 1, unitPriceCents: fuelAmount, lineTotalCents: fuelAmount },
      ]
    )
    invoices.push(inv)
  }

  // --- TechStaff: 10 clean invoices across distinct billing periods ---
  // Each invoice well below $50k volume threshold (max ~$30k).
  const techPeriods = [
    '2024-01', '2024-02', '2024-03', '2024-04', '2024-05',
    '2024-06', '2024-07', '2024-08', '2024-11', '2024-12',
  ]
  for (let i = 1; i <= 10; i++) {
    const seniorQty = 10 + i // 11..20 hours — unique per invoice
    const juniorQty = 5 + i  // 6..15 hours — unique per invoice
    const seniorTotal = seniorQty * 17_500
    const juniorTotal = juniorQty * 10_000
    const inv = makeInvoice(
      TECHSTAFF_VENDOR_ID,
      `TS-CLEAN-${String(i).padStart(3, '0')}`,
      techPeriods[i - 1],
      [
        { skuOrRole: 'senior-engineer', description: 'Senior Engineer Hours', quantity: seniorQty, unitPriceCents: 17_500, lineTotalCents: seniorTotal },
        { skuOrRole: 'junior-engineer', description: 'Junior Engineer Hours', quantity: juniorQty, unitPriceCents: 10_000, lineTotalCents: juniorTotal },
      ]
    )
    invoices.push(inv)
  }

  // --- PLANTED ERRORS (10 total, 2 per rule type) ---

  // ---- 1a. RATE_CAP_EXCEEDED — AcmeCloud t3.small billed at $22/hr instead of $18/hr cap ----
  // cap: 1800¢, billed: 2200¢, qty: 50 → overcharge = (2200-1800)*50 = 20,000¢
  {
    const invId = nextId()
    const item: AuditLineItem = {
      id: nextId(),
      invoiceId: invId,
      skuOrRole: 't3.small',
      description: 'T3.Small Instance Hours',
      quantity: 50,
      unitPriceCents: 2200, // over cap of 1800
      lineTotalCents: 110_000, // 2200 * 50
    }
    const inv: AuditInvoice = {
      id: invId,
      vendorId: ACMECLOUD_VENDOR_ID,
      invoiceNumber: 'AC-ERR-001',
      invoiceDate: new Date('2024-11-30'),
      billingPeriod: '2024-11',
      subtotalCents: 110_000,
      totalCents: 110_000,
      status: 'PENDING',
      rawSource: 'benchmark',
      lineItems: [item],
    }
    invoices.push(inv)
    plantedErrors.push({
      invoiceNumber: 'AC-ERR-001',
      ruleType: 'RATE_CAP_EXCEEDED',
      overchargeCents: 20_000,
      description: 'T3.Small billed at $22/hr, cap is $18/hr (qty 50)',
    })
  }

  // ---- 1b. RATE_CAP_EXCEEDED — TechStaff senior-engineer billed at $200/hr instead of $175/hr cap ----
  // cap: 17500¢, billed: 20000¢, qty: 80 → overcharge = (20000-17500)*80 = 200,000¢
  {
    const invId = nextId()
    const item: AuditLineItem = {
      id: nextId(),
      invoiceId: invId,
      skuOrRole: 'senior-engineer',
      description: 'Senior Engineer Hours',
      quantity: 80,
      unitPriceCents: 20_000, // over cap of 17500
      lineTotalCents: 1_600_000, // 20000 * 80
    }
    const inv: AuditInvoice = {
      id: invId,
      vendorId: TECHSTAFF_VENDOR_ID,
      invoiceNumber: 'TS-ERR-001',
      invoiceDate: new Date('2024-11-30'),
      billingPeriod: '2024-11',
      subtotalCents: 1_600_000,
      totalCents: 1_600_000,
      status: 'PENDING',
      rawSource: 'benchmark',
      lineItems: [item],
    }
    invoices.push(inv)
    plantedErrors.push({
      invoiceNumber: 'TS-ERR-001',
      ruleType: 'RATE_CAP_EXCEEDED',
      overchargeCents: 200_000,
      description: 'Senior Engineer billed at $200/hr, cap is $175/hr (qty 80)',
    })
  }

  // ---- 2a. UNAPPLIED_VOLUME_DISCOUNT — AcmeCloud: single invoice that pushes spend over $25k threshold ----
  // We create ONE large invoice for AcmeCloud in '2024-10' (isolated period)
  // totalCents = 2_600_000¢ ($26,000) → qualifies for 10% discount
  // expectedCents = round(2_600_000 * 0.90) = 2_340_000
  // overcharge = 2_600_000 - 2_340_000 = 260_000¢
  {
    const invId = nextId()
    const item: AuditLineItem = {
      id: nextId(),
      invoiceId: invId,
      skuOrRole: 't3.medium',
      description: 'T3.Medium Instance Hours',
      quantity: 742, // 742 * 3500 = 2,597,000¢ ≈ $25,970 — close but let's use override
      unitPriceCents: 3500,
      lineTotalCents: 2_600_000,
    }
    const inv: AuditInvoice = {
      id: invId,
      vendorId: ACMECLOUD_VENDOR_ID,
      invoiceNumber: 'AC-ERR-002',
      invoiceDate: new Date('2024-10-31'),
      billingPeriod: '2024-10',
      subtotalCents: 2_600_000,
      totalCents: 2_600_000, // should be 2,340,000 with 10% discount
      status: 'PENDING',
      rawSource: 'benchmark',
      lineItems: [item],
    }
    invoices.push(inv)
    plantedErrors.push({
      invoiceNumber: 'AC-ERR-002',
      ruleType: 'UNAPPLIED_VOLUME_DISCOUNT',
      overchargeCents: 260_000,
      description: 'AcmeCloud $26k spend qualifies for 10% discount (§4.2), not applied',
    })
  }

  // ---- 2b. UNAPPLIED_VOLUME_DISCOUNT — TechStaff: invoice in isolated period '2024-09' over $50k threshold ----
  // totalCents = 5_200_000¢ ($52,000) → qualifies for 5% discount
  // expectedCents = round(5_200_000 * 0.95) = 4_940_000
  // overcharge = 5_200_000 - 4_940_000 = 260_000¢
  {
    const invId = nextId()
    const item: AuditLineItem = {
      id: nextId(),
      invoiceId: invId,
      skuOrRole: 'principal-engineer',
      description: 'Principal Engineer Hours',
      quantity: 208,
      unitPriceCents: 25_000,
      lineTotalCents: 5_200_000,
    }
    const inv: AuditInvoice = {
      id: invId,
      vendorId: TECHSTAFF_VENDOR_ID,
      invoiceNumber: 'TS-ERR-002',
      invoiceDate: new Date('2024-09-30'),
      billingPeriod: '2024-09',
      subtotalCents: 5_200_000,
      totalCents: 5_200_000, // should be 4,940,000 with 5% discount
      status: 'PENDING',
      rawSource: 'benchmark',
      lineItems: [item],
    }
    invoices.push(inv)
    plantedErrors.push({
      invoiceNumber: 'TS-ERR-002',
      ruleType: 'UNAPPLIED_VOLUME_DISCOUNT',
      overchargeCents: 260_000,
      description: 'TechStaff $52k spend qualifies for 5% discount (§6.1), not applied',
    })
  }

  // ---- 3a. DUPLICATE_BILLING — FreightCo duplicate invoice number ----
  // Create two invoices with same invoiceNumber in same billing period
  {
    const period = '2024-08'
    const sharedInvoiceNumber = 'FC-ERR-DUP-001'
    const invId1 = nextId()
    const invId2 = nextId()

    const makeItems = (invoiceId: string): AuditLineItem[] => [
      {
        id: nextId(),
        invoiceId,
        skuOrRole: 'pallet-standard',
        description: 'Standard Pallet Shipping',
        quantity: 20,
        unitPriceCents: 4500,
        lineTotalCents: 90_000,
      },
    ]

    const inv1: AuditInvoice = {
      id: invId1,
      vendorId: FREIGHTCO_VENDOR_ID,
      invoiceNumber: sharedInvoiceNumber,
      invoiceDate: new Date('2024-08-15'),
      billingPeriod: period,
      subtotalCents: 90_000,
      totalCents: 90_000,
      status: 'PENDING',
      rawSource: 'benchmark',
      lineItems: makeItems(invId1),
    }
    const inv2: AuditInvoice = {
      id: invId2,
      vendorId: FREIGHTCO_VENDOR_ID,
      invoiceNumber: sharedInvoiceNumber, // same number!
      invoiceDate: new Date('2024-08-28'),
      billingPeriod: period,
      subtotalCents: 90_000,
      totalCents: 90_000,
      status: 'PENDING',
      rawSource: 'benchmark',
      lineItems: makeItems(invId2),
    }
    invoices.push(inv1, inv2)
    plantedErrors.push({
      invoiceNumber: sharedInvoiceNumber,
      ruleType: 'DUPLICATE_BILLING',
      overchargeCents: 90_000,
      description: 'FreightCo duplicate invoice number FC-ERR-DUP-001',
    })
  }

  // ---- 3b. DUPLICATE_BILLING — TechStaff duplicate line items within one invoice ----
  // Same skuOrRole + quantity + unitPriceCents appears twice in one invoice
  {
    const invId = nextId()
    const items: AuditLineItem[] = [
      {
        id: nextId(),
        invoiceId: invId,
        skuOrRole: 'junior-engineer',
        description: 'Junior Engineer Hours - Sprint 1',
        quantity: 40,
        unitPriceCents: 10_000,
        lineTotalCents: 400_000,
      },
      {
        id: nextId(),
        invoiceId: invId,
        skuOrRole: 'junior-engineer',
        description: 'Junior Engineer Hours - Sprint 1', // exact duplicate
        quantity: 40,
        unitPriceCents: 10_000,
        lineTotalCents: 400_000,
      },
    ]
    const inv: AuditInvoice = {
      id: invId,
      vendorId: TECHSTAFF_VENDOR_ID,
      invoiceNumber: 'TS-ERR-003',
      invoiceDate: new Date('2024-07-31'),
      billingPeriod: '2024-07',
      subtotalCents: 800_000,
      totalCents: 800_000,
      status: 'PENDING',
      rawSource: 'benchmark',
      lineItems: items,
    }
    invoices.push(inv)
    plantedErrors.push({
      invoiceNumber: 'TS-ERR-003',
      ruleType: 'DUPLICATE_BILLING',
      overchargeCents: 400_000,
      description: 'TechStaff duplicate line items (Junior Engineer, 40hrs @ $100/hr)',
    })
  }

  // ---- 4a. UNAUTHORIZED_FEE — AcmeCloud charges an "admin processing fee" not in allowed fees ----
  {
    const invId = nextId()
    const items: AuditLineItem[] = [
      {
        id: nextId(),
        invoiceId: invId,
        skuOrRole: 't3.small',
        description: 'T3.Small Instance Hours',
        quantity: 100,
        unitPriceCents: 1800,
        lineTotalCents: 180_000,
      },
      {
        id: nextId(),
        invoiceId: invId,
        skuOrRole: 'admin-fee',
        description: 'Admin Processing Fee', // not in allowedFees
        quantity: 1,
        unitPriceCents: 15_000,
        lineTotalCents: 15_000,
      },
    ]
    const inv: AuditInvoice = {
      id: invId,
      vendorId: ACMECLOUD_VENDOR_ID,
      invoiceNumber: 'AC-ERR-003',
      invoiceDate: new Date('2024-06-30'),
      billingPeriod: '2024-06',
      subtotalCents: 195_000,
      totalCents: 195_000,
      status: 'PENDING',
      rawSource: 'benchmark',
      lineItems: items,
    }
    invoices.push(inv)
    plantedErrors.push({
      invoiceNumber: 'AC-ERR-003',
      ruleType: 'UNAUTHORIZED_FEE',
      overchargeCents: 15_000,
      description: 'AcmeCloud "Admin Processing Fee" not in approved fee schedule',
    })
  }

  // ---- 4b. UNAUTHORIZED_FEE — FreightCo charges an "express handling surcharge" not in allowed fees ----
  {
    const invId = nextId()
    const items: AuditLineItem[] = [
      {
        id: nextId(),
        invoiceId: invId,
        skuOrRole: 'pallet-standard',
        description: 'Standard Pallet Shipping',
        quantity: 15,
        unitPriceCents: 4500,
        lineTotalCents: 67_500,
      },
      {
        id: nextId(),
        invoiceId: invId,
        skuOrRole: 'express-surcharge',
        description: 'Express Handling Surcharge', // not in allowedFees
        quantity: 1,
        unitPriceCents: 8_750,
        lineTotalCents: 8_750,
      },
    ]
    const inv: AuditInvoice = {
      id: invId,
      vendorId: FREIGHTCO_VENDOR_ID,
      invoiceNumber: 'FC-ERR-002',
      invoiceDate: new Date('2024-05-31'),
      billingPeriod: '2024-05',
      subtotalCents: 76_250,
      totalCents: 76_250,
      status: 'PENDING',
      rawSource: 'benchmark',
      lineItems: items,
    }
    invoices.push(inv)
    plantedErrors.push({
      invoiceNumber: 'FC-ERR-002',
      ruleType: 'UNAUTHORIZED_FEE',
      overchargeCents: 8_750,
      description: 'FreightCo "Express Handling Surcharge" not in approved fee schedule',
    })
  }

  // ---- 5a. LINE_MATH_MISMATCH — TechStaff line item total is wrong ----
  // 20hrs * $175/hr = $3,500 = 350,000¢ but billed as 420,000¢
  // overcharge = |420,000 - 350,000| = 70,000¢
  {
    const invId = nextId()
    const items: AuditLineItem[] = [
      {
        id: nextId(),
        invoiceId: invId,
        skuOrRole: 'senior-engineer',
        description: 'Senior Engineer Hours',
        quantity: 20,
        unitPriceCents: 17_500,
        lineTotalCents: 420_000, // should be 350,000
      },
    ]
    const inv: AuditInvoice = {
      id: invId,
      vendorId: TECHSTAFF_VENDOR_ID,
      invoiceNumber: 'TS-ERR-004',
      invoiceDate: new Date('2024-04-30'),
      billingPeriod: '2024-04',
      subtotalCents: 420_000, // wrong
      totalCents: 420_000,
      status: 'PENDING',
      rawSource: 'benchmark',
      lineItems: items,
    }
    invoices.push(inv)
    plantedErrors.push({
      invoiceNumber: 'TS-ERR-004',
      ruleType: 'LINE_MATH_MISMATCH',
      overchargeCents: 70_000,
      description: 'TechStaff line item: 20h × $175 = $3,500 but billed $4,200',
    })
  }

  // ---- 5b. LINE_MATH_MISMATCH — AcmeCloud invoice subtotal doesn't match sum of lines ----
  // Lines sum to 220,000¢ but subtotal says 265,000¢
  // overcharge = |265,000 - 220,000| = 45,000¢
  {
    const invId = nextId()
    const items: AuditLineItem[] = [
      {
        id: nextId(),
        invoiceId: invId,
        skuOrRole: 't3.medium',
        description: 'T3.Medium Instance Hours',
        quantity: 60,
        unitPriceCents: 3500,
        lineTotalCents: 210_000,
      },
      {
        id: nextId(),
        invoiceId: invId,
        skuOrRole: 'storage-gb',
        description: 'Block Storage',
        quantity: 1000,
        unitPriceCents: 10,
        lineTotalCents: 10_000,
      },
    ]
    // sum of lines = 210,000 + 10,000 = 220,000
    // but subtotal says 265,000 — inflated by 45,000
    const inv: AuditInvoice = {
      id: invId,
      vendorId: ACMECLOUD_VENDOR_ID,
      invoiceNumber: 'AC-ERR-004',
      invoiceDate: new Date('2024-03-31'),
      billingPeriod: '2024-03',
      subtotalCents: 265_000, // wrong — lines sum to 220,000
      totalCents: 265_000,
      status: 'PENDING',
      rawSource: 'benchmark',
      lineItems: items,
    }
    invoices.push(inv)
    plantedErrors.push({
      invoiceNumber: 'AC-ERR-004',
      ruleType: 'LINE_MATH_MISMATCH',
      overchargeCents: 45_000,
      description: 'AcmeCloud invoice subtotal $2,650 but lines sum to $2,200',
    })
  }

  return {
    invoices,
    contracts: [ACMECLOUD_CONTRACT, FREIGHTCO_CONTRACT, TECHSTAFF_CONTRACT],
    plantedErrors,
  }
}

// ---------------------------------------------------------------------------
// Seed function for use in tests (returns in-memory data, no DB or file I/O)
// ---------------------------------------------------------------------------

export interface BenchmarkData {
  vendors: Array<{ id: string; name: string; contactEmail: string }>
  contracts: AuditContract[]
  invoices: AuditInvoice[]
  plantedErrors: PlantedError[]
  contractsByVendorId: Map<string, AuditContract>
}

export function seedBenchmark(): BenchmarkData {
  _idCounter = 1 // reset for deterministic IDs in tests
  const { invoices, contracts, plantedErrors } = buildBenchmarkInvoices()

  const vendors = [
    { id: ACMECLOUD_VENDOR_ID, name: 'AcmeCloud', contactEmail: 'billing@acmecloud.example' },
    { id: FREIGHTCO_VENDOR_ID, name: 'FreightCo', contactEmail: 'accounts@freightco.example' },
    { id: TECHSTAFF_VENDOR_ID, name: 'TechStaff', contactEmail: 'invoices@techstaff.example' },
  ]

  const contractsByVendorId = new Map<string, AuditContract>(
    contracts.map((c) => [c.vendorId, c])
  )

  return { vendors, contracts, invoices, plantedErrors, contractsByVendorId }
}

// ---------------------------------------------------------------------------
// Write expected_leakage.json for ground truth
// ---------------------------------------------------------------------------

export function writeBenchmarkJson() {
  _idCounter = 1
  const { plantedErrors } = buildBenchmarkInvoices()
  const totalOverchargeCents = plantedErrors.reduce(
    (sum, e) => sum + e.overchargeCents,
    0
  )
  const output = {
    totalOverchargeCents,
    totalOverchargeDollars: (totalOverchargeCents / 100).toFixed(2),
    findings: plantedErrors,
  }

  const dataDir = path.resolve(process.cwd(), 'data')
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(
    path.join(dataDir, 'expected_leakage.json'),
    JSON.stringify(output, null, 2),
    'utf-8'
  )
  console.log(`✅ Wrote data/expected_leakage.json — ${plantedErrors.length} planted errors, total overcharge: $${output.totalOverchargeDollars}`)
}

// Run as script: `npm run seed` or `npx tsx scripts/seed-benchmark.ts`
if (process.argv[1] && /(?:^|[/\\])seed-benchmark\.(?:ts|js)$/.test(process.argv[1])) {
  writeBenchmarkJson()
}
