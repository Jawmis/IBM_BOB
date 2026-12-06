/**
 * Invoice Parser
 *
 * Parses uploaded invoice files into structured ParsedInvoice objects.
 *
 * CSV: fully deterministic, no LLM.
 * PDF: text extraction via `unpdf` (pure ESM), then LLM mapping in real mode.
 *
 * Expected CSV column format (case-insensitive headers):
 *   invoiceNumber, invoiceDate, billingPeriod, subtotalCents, totalCents,
 *   skuOrRole, description, quantity, unitPriceCents, lineTotalCents
 *
 * One CSV may contain multiple invoices (grouped by invoiceNumber).
 */

import { z } from 'zod'
import { parse as parseCSV } from 'csv-parse/sync'
import { callLLM } from '@/lib/llm'
import { ParsedInvoiceSchema, type ParsedInvoice } from '@/lib/types'

// ---------------------------------------------------------------------------
// CSV parsing (deterministic)
// ---------------------------------------------------------------------------

/** Parse one or more invoices from a CSV string. Groups rows by invoiceNumber. */
export function parseInvoiceCSV(csvText: string): ParsedInvoice[] {
  const rows: Record<string, string>[] = parseCSV(csvText, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    cast: false, // keep all as strings, we coerce below
  })

  if (rows.length === 0) {
    throw new Error('CSV is empty or has no data rows')
  }

  // Group by invoiceNumber
  const byInvoice = new Map<string, typeof rows>()
  for (const row of rows) {
    const num = normalizeHeader(row, 'invoicenumber')
    if (!num) throw new Error(`Row missing invoiceNumber: ${JSON.stringify(row)}`)
    if (!byInvoice.has(num)) byInvoice.set(num, [])
    byInvoice.get(num)!.push(row)
  }

  const invoices: ParsedInvoice[] = []
  for (const [invoiceNumber, invoiceRows] of byInvoice) {
    const first = invoiceRows[0]

    const lineItems = invoiceRows.map((row) => ({
      skuOrRole: normalizeHeader(row, 'skuorrole') ?? '',
      description: normalizeHeader(row, 'description') ?? '',
      quantity: Number(normalizeHeader(row, 'quantity') ?? NaN),
      unitPriceCents: Number(normalizeHeader(row, 'unitpricecents') ?? NaN),
      lineTotalCents: Number(normalizeHeader(row, 'linetotalcents') ?? NaN),
    }))

    const subtotalCents =
      normalizeHeader(first, 'subtotalcents') ? Number(normalizeHeader(first, 'subtotalcents')) : lineItems.reduce((s, li) => s + li.lineTotalCents, 0)

    const totalCents =
      normalizeHeader(first, 'totalcents') ? Number(normalizeHeader(first, 'totalcents')) : subtotalCents

    const raw = ParsedInvoiceSchema.safeParse({
      invoiceNumber,
      invoiceDate: normalizeHeader(first, 'invoicedate') ?? new Date().toISOString().slice(0, 10),
      billingPeriod: normalizeHeader(first, 'billingperiod') ?? invoiceNumber.slice(0, 7),
      subtotalCents,
      totalCents,
      lineItems,
    })

    if (!raw.success) {
      const errs = raw.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
      throw new Error(`Invalid CSV row data for invoice ${invoiceNumber}: ${errs}`)
    }

    invoices.push(raw.data)
  }

  return invoices
}

/** Case-insensitive header lookup (strip spaces and underscores too). */
function normalizeHeader(row: Record<string, string>, key: string): string | undefined {
  for (const [k, v] of Object.entries(row)) {
    if (k.toLowerCase().replace(/[\s_]/g, '') === key) return v
  }
  return undefined
}

// ---------------------------------------------------------------------------
// PDF parsing (unpdf for text extraction, LLM for structure)
// ---------------------------------------------------------------------------

const MOCK_INVOICE: ParsedInvoice = {
  invoiceNumber: 'MOCK-INV-001',
  invoiceDate: '2024-11-30',
  billingPeriod: '2024-11',
  subtotalCents: 180_000,
  totalCents: 180_000,
  lineItems: [
    {
      skuOrRole: 't3.small',
      description: 'T3.Small Instance Hours',
      quantity: 100,
      unitPriceCents: 1800,
      lineTotalCents: 180_000,
    },
  ],
}

function buildInvoiceExtractionPrompt(text: string): string {
  return `Extract invoice line items from the text below. Output ONLY a JSON object:

{
  "invoiceNumber": "string",
  "invoiceDate": "YYYY-MM-DD",
  "billingPeriod": "YYYY-MM",
  "subtotalCents": number (integer cents),
  "totalCents": number (integer cents),
  "lineItems": [
    {
      "skuOrRole": "string",
      "description": "string",
      "quantity": number,
      "unitPriceCents": number (integer cents),
      "lineTotalCents": number (integer cents)
    }
  ]
}

INVOICE TEXT:
${text.slice(0, 8000)}`
}

/** Extract text from a PDF buffer using unpdf (pure ESM). */
async function extractPdfText(pdfBuffer: Uint8Array): Promise<string> {
  const { getDocumentProxy, extractText } = await import('unpdf')
  const pdf = await getDocumentProxy(pdfBuffer)
  const { text } = await extractText(pdf, { mergePages: true })
  return text
}

/** Exported for use by contract route — extracts raw text from a PDF buffer. */
export async function extractPdfTextFromBuffer(buf: Buffer): Promise<string> {
  return extractPdfText(new Uint8Array(buf))
}

/** Parse a single invoice from a PDF buffer. */
export async function parseInvoicePDF(pdfBuffer: Buffer): Promise<ParsedInvoice> {
  const text = await extractPdfText(new Uint8Array(pdfBuffer))
  const mockResponse = JSON.stringify(MOCK_INVOICE)
  const prompt = buildInvoiceExtractionPrompt(text)

  const llmOutput = await callLLM(prompt, mockResponse)

  try {
    const obj = JSON.parse(llmOutput)
    const result = ParsedInvoiceSchema.safeParse(obj)
    if (result.success) return result.data
    const errs = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    throw new Error(`Invalid invoice structure from LLM: ${errs}`)
  } catch (e) {
    throw new Error(`Failed to parse invoice PDF: ${e instanceof Error ? e.message : String(e)}`)
  }
}
