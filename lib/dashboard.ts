import prisma from "@/lib/prisma";

export async function dashboardData(currency: string) {
  const [findings, invoices, recoveries, observations, documents] =
    await Promise.all([
      prisma.auditFinding.findMany({
        where: { workspaceId: "local", invoice: { currency } },
        include: {
          invoice: { include: { vendor: true } },
          lineItem: true,
          contract: true,
          recoveries: true,
        },
        orderBy: { overchargeCents: "desc" },
      }),
      prisma.invoice.findMany({
        where: { workspaceId: "local", currency },
        include: { vendor: true },
      }),
      prisma.recovery.findMany({
        where: { workspaceId: "local", currency },
        orderBy: { recoveredAt: "asc" },
      }),
      prisma.findingObservation.findMany({
        where: {
          finding: { workspaceId: "local", invoice: { currency } },
          run: { status: "SUCCEEDED" },
        },
        select: { createdAt: true, findingId: true, evidenceJson: true },
      }),
      prisma.document.count({
        where: { workspaceId: "local", reviewStatus: "NEEDS_REVIEW" },
      }),
    ]);
  const active = findings.filter(
    (f) => !f.supersededAt && !["RECOVERED", "DISMISSED"].includes(f.status),
  );
  // Conservative exposure: largest remaining finding per invoice, capped at billed
  // total. Avoid presenting overlapping rule totals as independently recoverable.
  const exposureFor = (items: typeof active) => {
    const byInvoice = new Map<string, number>();
    for (const f of items)
      byInvoice.set(
        f.invoiceId,
        Math.max(
          byInvoice.get(f.invoiceId) ?? 0,
          Math.min(
            f.invoice.totalCents,
            Math.max(
              0,
              f.overchargeCents -
                f.recoveries.reduce((s, r) => s + r.amountCents, 0),
            ),
          ),
        ),
      );
    return [...byInvoice.values()].reduce((s, n) => s + n, 0);
  };
  const vendors = [
    ...new Map(invoices.map((i) => [i.vendor.id, i.vendor])).values(),
  ]
    .map((v) => ({
      ...v,
      exposureCents: exposureFor(
        active.filter((f) => f.invoice.vendorId === v.id),
      ),
      findingCount: active.filter((f) => f.invoice.vendorId === v.id).length,
    }))
    .sort((a, b) => b.exposureCents - a.exposureCents);
  const dates = new Map<
    string,
    { date: string; caughtCents: number; recoveredCents: number }
  >();
  const seen = new Set<string>();
  for (const o of observations.sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  )) {
    if (seen.has(o.findingId)) continue;
    seen.add(o.findingId);
    const date = o.createdAt.toISOString().slice(0, 10);
    const point = dates.get(date) ?? {
      date,
      caughtCents: 0,
      recoveredCents: 0,
    };
    point.caughtCents += JSON.parse(o.evidenceJson).overchargeCents;
    dates.set(date, point);
  }
  for (const r of recoveries) {
    const date = r.recoveredAt.toISOString().slice(0, 10);
    const point = dates.get(date) ?? {
      date,
      caughtCents: 0,
      recoveredCents: 0,
    };
    point.recoveredCents += r.amountCents;
    dates.set(date, point);
  }
  return {
    currency,
    findings,
    vendors,
    invoices,
    reviewCount: documents,
    kpis: {
      totalSpendCents: invoices
        .filter((i) => i.status !== "BLOCKED")
        .reduce((s, i) => s + i.totalCents, 0),
      flaggedExposureCents: exposureFor(active),
      grossFlaggedCents: active.reduce((s, f) => s + f.overchargeCents, 0),
      recoveredCents: recoveries.reduce((s, r) => s + r.amountCents, 0),
      flaggedInvoiceCount: new Set(active.map((f) => f.invoiceId)).size,
    },
    trend: [...dates.values()].sort((a, b) => a.date.localeCompare(b.date)),
    exposurePolicy:
      "Conservative estimate: largest remaining finding per invoice, capped at the invoice total. Overlapping rule amounts are not added.",
  };
}
