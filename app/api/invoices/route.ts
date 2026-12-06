import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { parseInvoiceCSV, parseInvoicePDF } from "@/lib/extractor/invoice";
import { runAndPersistAudit } from "@/lib/audit-runner";
import type { ParsedInvoice } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const vendorId = form.get("vendorId");
    if (typeof vendorId !== "string" || !vendorId)
      return fail("Select a vendor", 400);
    if (!(await prisma.vendor.findUnique({ where: { id: vendorId } })))
      return fail("Vendor not found", 404);
    if (!(await prisma.contract.findFirst({ where: { vendorId } })))
      return fail("Upload a contract for this vendor first", 400);
    const files = form.getAll("file");
    if (!files.length || files.length > 20)
      return fail("Upload between 1 and 20 files", 400);
    const parsed: { invoice: ParsedInvoice; source: string }[] = [];
    for (const file of files) {
      if (!(file instanceof File) || !file.size || file.size > 10 * 1024 * 1024)
        return fail("Each file must be nonempty and at most 10 MB", 400);
      const ext = file.name.toLowerCase();
      if (ext.endsWith(".pdf"))
        parsed.push({
          invoice: await parseInvoicePDF(Buffer.from(await file.arrayBuffer())),
          source: file.name,
        });
      else if (ext.endsWith(".csv"))
        parsed.push(
          ...parseInvoiceCSV(await file.text()).map((invoice) => ({
            invoice,
            source: file.name,
          })),
        );
      else return fail(`Unsupported file: ${file.name}. Use CSV or PDF.`, 400);
    }
    const result = await prisma.$transaction(
      async (tx) => {
        for (const { invoice, source } of parsed) {
          await tx.invoice.create({
            data: {
              vendorId,
              invoiceNumber: invoice.invoiceNumber,
              invoiceDate: new Date(invoice.invoiceDate),
              billingPeriod: invoice.billingPeriod,
              subtotalCents: invoice.subtotalCents,
              totalCents: invoice.totalCents,
              rawSource: source,
              lineItems: { create: invoice.lineItems },
            },
          });
        }
        const affected = await tx.invoice.findMany({
          where: {
            vendorId,
            billingPeriod: {
              in: [...new Set(parsed.map((p) => p.invoice.billingPeriod))],
            },
          },
          select: { id: true },
        });
        const findingsCreated = await runAndPersistAudit(
          affected.map((i) => i.id),
          tx,
        );
        return { created: parsed.length, findingsCreated };
      },
      { timeout: 30000 },
    );
    return NextResponse.json({ data: result });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Upload failed", 400);
  }
}

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}
