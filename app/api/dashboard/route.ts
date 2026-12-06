import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { connection } from "next/server";
import { isMockMode } from '@/lib/llm';

function ok<T>(data: T) {
  return NextResponse.json({ data });
}
function err(message: string, status = 500) {
  return NextResponse.json({ error: message }, { status });
}

/**
 * GET /api/dashboard
 * Returns:
 *   - kpis: totalSpendCents, totalLeakageCents, leakageRatePercent, flaggedInvoiceCount
 *   - findings: all AuditFinding rows joined with invoice, lineItem, vendor, contract details
 */
export async function GET() {
  await connection();
  try {
    // ---- KPI aggregates ----
    const invoices = await prisma.invoice.findMany({
      select: { totalCents: true, status: true },
    });

    const totalSpendCents = invoices.reduce((s, inv) => s + inv.totalCents, 0);
    const flaggedInvoiceCount = invoices.filter(
      (inv) => inv.status === "AUDITED",
    ).length;

    const findingsAggregate = await prisma.auditFinding.aggregate({
      _sum: { overchargeCents: true },
    });
    const totalLeakageCents = findingsAggregate._sum.overchargeCents ?? 0;

    const leakageRatePercent =
      totalSpendCents > 0
        ? parseFloat(((totalLeakageCents / totalSpendCents) * 100).toFixed(2))
        : 0;

    // ---- Full findings list ----
    const findings = await prisma.auditFinding.findMany({
      orderBy: { overchargeCents: "desc" },
      include: {
        invoice: {
          include: { vendor: true },
        },
        lineItem: true,
        contract: true,
      },
    });

    return ok({
      extractionMode: isMockMode() ? 'mock' : 'live',
      kpis: {
        totalSpendCents,
        totalLeakageCents,
        leakageRatePercent,
        flaggedInvoiceCount,
      },
      findings,
    });
  } catch (e) {
    return err(
      e instanceof Error ? e.message : "Failed to load dashboard data",
    );
  }
}
