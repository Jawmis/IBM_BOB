import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { seedBenchmark } from "@/scripts/seed-benchmark";
import { runAndPersistAudit } from "@/lib/audit-runner";

function ok<T>(data: T) {
  return NextResponse.json({ data });
}
function err(message: string, status = 500) {
  return NextResponse.json({ error: message }, { status });
}

/**
 * POST /api/demo/seed
 *
 * Resets all demo data, loads the 3 benchmark contracts + 50 invoices,
 * runs the full audit engine, and returns KPI summary + findings count.
 *
 * This is the "Load Demo Dataset" action from the UI.
 */
export async function POST() {
  try {
    return await prisma.$transaction(
      async (prisma) => {
        // ---- Clear existing data ----
        await prisma.auditFinding.deleteMany();
        await prisma.invoiceLineItem.deleteMany();
        await prisma.invoice.deleteMany();
        await prisma.contract.deleteMany();
        await prisma.vendor.deleteMany();

        // ---- Load benchmark data ----
        const { vendors, contracts, invoices } = seedBenchmark();

        // Insert vendors
        for (const v of vendors) {
          await prisma.vendor.create({
            data: { id: v.id, name: v.name, contactEmail: v.contactEmail },
          });
        }

        // Insert contracts
        for (const c of contracts) {
          await prisma.contract.create({
            data: {
              id: c.id,
              vendorId: c.vendorId,
              title: c.title,
              effectiveDate: c.effectiveDate,
              expiryDate: c.expiryDate ?? null,
              rawText: c.rawText,
              extractedRulesJson: c.extractedRulesJson,
            },
          });
        }

        // Insert invoices + line items
        for (const inv of invoices) {
          await prisma.invoice.create({
            data: {
              id: inv.id,
              vendorId: inv.vendorId,
              invoiceNumber: inv.invoiceNumber,
              invoiceDate: inv.invoiceDate,
              billingPeriod: inv.billingPeriod,
              subtotalCents: inv.subtotalCents,
              totalCents: inv.totalCents,
              status: inv.status,
              rawSource: inv.rawSource,
              lineItems: {
                create: inv.lineItems.map((li) => ({
                  id: li.id,
                  skuOrRole: li.skuOrRole,
                  description: li.description,
                  quantity: li.quantity,
                  unitPriceCents: li.unitPriceCents,
                  lineTotalCents: li.lineTotalCents,
                })),
              },
            },
          });
        }

        // ---- Run the full audit ----
        const findingsCount = await runAndPersistAudit(undefined, prisma);

        // ---- Aggregate KPIs ----
        const allInvoices = await prisma.invoice.findMany({
          select: { totalCents: true, status: true },
        });
        const totalSpendCents = allInvoices.reduce(
          (s, i) => s + i.totalCents,
          0,
        );
        const flaggedInvoiceCount = allInvoices.filter(
          (i) => i.status === "AUDITED",
        ).length;
        const agg = await prisma.auditFinding.aggregate({
          _sum: { overchargeCents: true },
        });
        const totalLeakageCents = agg._sum.overchargeCents ?? 0;
        const leakageRatePercent =
          totalSpendCents > 0
            ? parseFloat(
                ((totalLeakageCents / totalSpendCents) * 100).toFixed(2),
              )
            : 0;

        return ok({
          message: "Demo dataset loaded and audited",
          vendorsLoaded: vendors.length,
          contractsLoaded: contracts.length,
          invoicesLoaded: invoices.length,
          findingsCreated: findingsCount,
          kpis: {
            totalSpendCents,
            totalLeakageCents,
            leakageRatePercent,
            flaggedInvoiceCount,
          },
        });
      },
      { timeout: 30000 },
    );
  } catch (e) {
    return err(e instanceof Error ? e.message : "Demo seed failed");
  }
}
