/**
 * Shared audit runner used by API routes.
 * Runs the deterministic audit engine for one or more invoices
 * and persists all findings to the database.
 */

import prisma from "@/lib/prisma";
import { runAudit } from "@/lib/audit-engine/index";
import type { AuditInvoice, AuditContract } from "@/lib/types";

/** Prisma Invoice+LineItems shape → AuditInvoice */
function toAuditInvoice(inv: {
  id: string;
  vendorId: string;
  invoiceNumber: string;
  invoiceDate: Date;
  billingPeriod: string;
  subtotalCents: number;
  totalCents: number;
  status: string;
  rawSource: string;
  lineItems: {
    id: string;
    invoiceId: string;
    skuOrRole: string;
    description: string;
    quantity: number;
    unitPriceCents: number;
    lineTotalCents: number;
  }[];
}): AuditInvoice {
  return {
    id: inv.id,
    vendorId: inv.vendorId,
    invoiceNumber: inv.invoiceNumber,
    invoiceDate: inv.invoiceDate,
    billingPeriod: inv.billingPeriod,
    subtotalCents: inv.subtotalCents,
    totalCents: inv.totalCents,
    status: inv.status,
    rawSource: inv.rawSource,
    lineItems: inv.lineItems.map((li) => ({
      id: li.id,
      invoiceId: li.invoiceId,
      skuOrRole: li.skuOrRole,
      description: li.description,
      quantity: li.quantity,
      unitPriceCents: li.unitPriceCents,
      lineTotalCents: li.lineTotalCents,
    })),
  };
}

/** Prisma Contract shape → AuditContract */
function toAuditContract(c: {
  id: string;
  vendorId: string;
  title: string;
  effectiveDate: Date;
  expiryDate: Date | null;
  rawText: string;
  extractedRulesJson: string | null;
}): AuditContract {
  return {
    id: c.id,
    vendorId: c.vendorId,
    title: c.title,
    effectiveDate: c.effectiveDate,
    expiryDate: c.expiryDate,
    rawText: c.rawText,
    extractedRulesJson: c.extractedRulesJson,
  };
}

/**
 * Run the audit engine for the given invoice IDs (or all PENDING if none given)
 * and persist findings. Returns the count of new findings created.
 */
export async function runAndPersistAudit(
  invoiceIds?: string[],
  db: Pick<typeof prisma, "invoice" | "contract" | "auditFinding"> = prisma,
): Promise<number> {
  // Load invoices (with line items)
  const invoices = await db.invoice.findMany({
    where: invoiceIds ? { id: { in: invoiceIds } } : { status: "PENDING" },
    include: { lineItems: true },
  });

  if (invoices.length === 0) return 0;

  let totalFindings = 0;

  for (const inv of invoices) {
    // Find the active contract for this vendor
    const contract = await db.contract.findFirst({
      where: { vendorId: inv.vendorId },
      orderBy: { createdAt: "desc" },
    });
    if (!contract) continue;

    // All invoices for this vendor in the same billing period (for context checks)
    const siblingsRaw = await db.invoice.findMany({
      where: { vendorId: inv.vendorId, billingPeriod: inv.billingPeriod },
      include: { lineItems: true },
    });

    const auditInvoice = toAuditInvoice(inv);
    const auditContract = toAuditContract(contract);
    const siblings = siblingsRaw.map(toAuditInvoice);

    const findings = runAudit(auditInvoice, auditContract, siblings);

    // A clean re-audit must remove previous findings too.
    await db.auditFinding.deleteMany({ where: { invoiceId: inv.id } });
    if (findings.length > 0) {
      await db.auditFinding.createMany({
        data: findings.map((f) => ({
          invoiceId: f.invoiceId,
          lineItemId: f.lineItemId,
          contractId: f.contractId,
          ruleType: f.ruleType,
          severity: f.severity,
          expectedCents: f.expectedCents,
          billedCents: f.billedCents,
          overchargeCents: f.overchargeCents,
          citedClauseSection: f.citedClauseSection,
          citedClauseQuote: f.citedClauseQuote,
          explanation: f.explanation,
          disputeDraft: f.disputeDraft,
          resolved: f.resolved,
        })),
      });
      totalFindings += findings.length;
    }

    // Mark invoice as audited
    await db.invoice.update({
      where: { id: inv.id },
      data: { status: findings.length > 0 ? "AUDITED" : "CLEAN" },
    });
  }

  return totalFindings;
}
