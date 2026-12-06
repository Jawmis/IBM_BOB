import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { extractContractRules } from '@/lib/extractor/contract'
import { extractPdfTextFromBuffer } from '@/lib/extractor/invoice'

function ok<T>(data: T, status = 200) {
  return NextResponse.json({ data }, { status })
}
function err(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status })
}

/** POST /api/contracts — upload a contract (PDF or TXT) and extract billing rules */
export async function POST(req: NextRequest) {
  try {
    const form = await req.formData()
    const file = form.get('file') as File | null
    const vendorId = form.get('vendorId') as string | null
    const vendorHint = form.get('vendorHint') as string | undefined

    if (!file) return err('No file provided')
    if (!vendorId) return err('vendorId is required')

    // Ensure vendor exists
    const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } })
    if (!vendor) return err(`Vendor ${vendorId} not found`, 404)

    // Extract raw text
    let rawText: string
    if (file.type === 'application/pdf' || file.name.endsWith('.pdf')) {
      const buf = Buffer.from(await file.arrayBuffer())
      rawText = await extractPdfTextFromBuffer(buf)
    } else {
      rawText = await file.text()
    }

    // Extract structured rules
    const rules = await extractContractRules(rawText, vendorHint ?? vendor.name)

    // Persist
    const contract = await prisma.contract.create({
      data: {
        vendorId,
        title: (form.get('title') as string | null) ?? file.name,
        effectiveDate: new Date(),
        rawText,
        extractedRulesJson: JSON.stringify(rules),
      },
    })

    return ok({ contract, rules })
  } catch (e) {
    return err(e instanceof Error ? e.message : 'Upload failed', 500)
  }
}

/** GET /api/contracts — list all contracts with vendor info */
export async function GET() {
  try {
    const contracts = await prisma.contract.findMany({
      include: { vendor: true },
      orderBy: { createdAt: 'desc' },
    })
    return ok(contracts)
  } catch (e) {
    return err(e instanceof Error ? e.message : 'Failed to fetch contracts', 500)
  }
}
