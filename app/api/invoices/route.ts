import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { parseInvoiceCSV, parseInvoicePDF } from '@/lib/extractor/invoice'
import { runAndPersistAudit } from '@/lib/audit-runner'

function ok<T>(data: T, status = 200) {
  return NextResponse.json({ data }, { status })
}
function err(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status })
}

/**
 * POST /api/invoices
 * Upload one or more invoice files (CSV or PDF).
 * Automatically runs the audit engine for affected vendors after parsing.
 *
 * FormData fields:
 *   vendorId: string
 *   file: File (repeatable — multiple files in one request)
 */
export async function POST(req: NextRequest) {
  try {
    const form = await req.formData()
    const vendorId = form.get('vendorId') as string | null
    if (!vendorId) return err('vendorId is required')

    const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } })
    if (!vendor) return err(`Vendor ${vendorId} not found`, 404)

    const files = form.getAll('file') as File[]
    if (files.length === 0) return err('No files provided')

    const createdInvoiceIds: string[] = []

    for (const file of files) {
      const isPdf = file.type === 'application/pdf' || file.name.endsWith('.pdf')
      const isCsv = file.type === 'text/csv' || file.name.endsWith('.csv')

      if (isPdf) {
        const buf = Buffer.from(await file.arrayBuffer())
        const parsed = await parseInvoicePDF(buf)
        const inv = await persistParsedInvoice(vendorId, parsed, file.name)
        createdInvoiceIds.push(inv.id)
      } else if (isCsv) {
        const text = await file.text()
        const parsedList = parseInvoiceCSV(text)
        for (const parsed of parsedList) {
          const inv = await persistParsedInvoice(vendorId, parsed, file.name)
          createdInvoiceIds.push(inv.id)
        }
      } else {
        return err(`Unsupported file type: ${file.name}. Use CSV or PDF.`)
      }
    }

    // Auto-run audit for all newly created invoices
    const findingsCount = await runAndPersistAudit(createdInvoiceIds)

    return ok({ created: createdInvoiceIds.length, findingsCreated: findingsCount })
  } catch (e) {
    return err(e instanceof Error ? e.message : 'Upload failed', 500)
  }
}

async function persistParsedInvoice(
  vendorId: string,
  parsed: Awaited<ReturnType<typeof parseInvoicePDF>>,
  rawSource: string
) {
  return prisma.invoice.create({
    data: {
      vendorId,
      invoiceNumber: parsed.invoiceNumber,
      invoiceDate: new Date(parsed.invoiceDate),
      billingPeriod: parsed.billingPeriod,
      subtotalCents: parsed.subtotalCents,
      totalCents: parsed.totalCents,
      rawSource,
      lineItems: {
        create: parsed.lineItems.map((li) => ({
          skuOrRole: li.skuOrRole,
          description: li.description,
          quantity: li.quantity,
          unitPriceCents: li.unitPriceCents,
          lineTotalCents: li.lineTotalCents,
        })),
      },
    },
  })
}
