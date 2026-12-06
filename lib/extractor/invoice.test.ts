import { describe, expect, it } from 'vitest'
import { parseInvoiceCSV } from './invoice'

const header = 'invoiceNumber,invoiceDate,billingPeriod,subtotalCents,totalCents,skuOrRole,description,quantity,unitPriceCents,lineTotalCents'
const row = 'INV-1,2024-11-30,2024-11,2000,2000,t3.small,Compute,1,2000,2000'
describe('CSV input validation', () => {
  it('groups line items into distinct invoices', () => {
    expect(parseInvoiceCSV(`${header}\n${row}\n${row.replace('INV-1', 'INV-2')}`)).toHaveLength(2)
  })
  it('preserves explicit zero totals instead of silently replacing them', () => {
    expect(parseInvoiceCSV(`${header}\n${row.replace(',2000,2000,t3', ',0,0,t3')}`)[0].totalCents).toBe(0)
  })
  it('rejects partially numeric money instead of truncating it', () => {
    expect(() => parseInvoiceCSV(`${header}\n${row.replace(',2000,2000,t3', ',2000junk,2000,t3')}`)).toThrow()
  })
  it('rejects invalid calendar dates and billing months', () => {
    expect(() => parseInvoiceCSV(`${header}\n${row.replace('2024-11-30', '2024-02-31')}`)).toThrow()
    expect(() => parseInvoiceCSV(`${header}\n${row.replaceAll('2024-11', '2024-13')}`)).toThrow()
  })
})
