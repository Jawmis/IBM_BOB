import prisma from "@/lib/prisma";
import { withApi } from "@/lib/api";
import { seedBenchmark } from "@/scripts/seed-benchmark";
import { randomUUID } from "node:crypto";

// Add the benchmark without deleting existing documents, cases or user edits.
export const POST = withApi(async (_req, ctx) => {
  const seed = seedBenchmark();
  await prisma.$transaction(
    async (tx) => {
      for (const v of seed.vendors)
        await tx.vendor.upsert({
          where: { id: v.id },
          create: { id: v.id, name: v.name, contactEmail: v.contactEmail },
          update: {},
        });
      for (const c of seed.contracts)
        await tx.contract.upsert({
          where: { id: c.id },
          update: {},
          create: {
            id: c.id,
            vendorId: c.vendorId,
            title: c.title,
            effectiveDate: c.effectiveDate,
            effectiveFrom: c.effectiveDate,
            effectiveTo: c.expiryDate ?? null,
            rawText: c.rawText,
            extractedRulesJson: c.extractedRulesJson,
            approvedAt: new Date(),
          },
        });
      for (const inv of seed.invoices)
        await tx.invoice.upsert({
          where: { id: inv.id },
          update: {},
          create: {
            id: inv.id,
            vendorId: inv.vendorId,
            invoiceNumber: inv.invoiceNumber,
            invoiceDate: inv.invoiceDate,
            billingDate: inv.invoiceDate,
            billingPeriod: inv.billingPeriod,
            subtotalCents: inv.subtotalCents,
            totalCents: inv.totalCents,
            rawSource: inv.rawSource,
            lineItems: {
              create: inv.lineItems.map(
                ({
                  id,
                  skuOrRole,
                  description,
                  quantity,
                  unitPriceCents,
                  lineTotalCents,
                }) => ({
                  id,
                  skuOrRole,
                  description,
                  quantity,
                  unitPriceCents,
                  lineTotalCents,
                }),
              ),
            },
          },
        });
      // Corrected benchmark text is a new immutable demo contract version.
      for (const c of seed.contracts) {
        const old = await tx.contract.findUnique({ where: { id: c.id } });
        if (old && old.extractedRulesJson !== c.extractedRulesJson)
          await tx.contract.upsert({
            where: { id: `${c.id}-corrected-v2` },
            update: {},
            create: {
              vendorId: c.vendorId,
              id: `${c.id}-corrected-v2`,
              title: `${c.title} — corrected demo terms`,
              version: 2,
              effectiveDate: c.effectiveDate,
              effectiveFrom: c.effectiveDate,
              effectiveTo: c.expiryDate ?? null,
              rawText: c.rawText,
              extractedRulesJson: c.extractedRulesJson,
              approvedAt: new Date(),
            },
          });
      }
      for (const v of seed.vendors)
        await tx.vendor.update({
          where: { id: v.id },
          data: { auditRevision: { increment: 1 } },
        });
      for (const v of seed.vendors)
        await tx.job.create({
          data: {
            kind: "AUDIT",
            stage: "AUDITING",
            idempotencyKey: `demo:${v.id}:${randomUUID()}`,
            payloadJson: JSON.stringify({ vendorId: v.id }),
          },
        });
      await tx.auditLog.create({
        data: {
          ...ctx,
          action: "DEMO_LOADED",
          entityType: "Workspace",
          entityId: "local",
          changesJson: JSON.stringify({
            invoices: seed.invoices.length,
            preservedExistingWork: true,
          }),
        },
      });
    },
    { timeout: 15000 },
  );
  return {
    invoicesLoaded: seed.invoices.length,
    message: "Benchmark added. Audit jobs queued. Existing work preserved.",
  };
});
