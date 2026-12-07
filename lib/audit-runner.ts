import prisma from "@/lib/prisma";
import { runAudit } from "@/lib/audit-engine";
import { ExtractedRulesSchema } from "@/lib/types";
import {
  fingerprint,
  evidenceHash,
  ruleKey,
  hash,
} from "@/lib/finding-identity.mjs";
import type { Prisma } from "@/app/generated/prisma/client";

type DB = Prisma.TransactionClient;

export async function runAndPersistAudit(
  invoiceIds?: string[],
  transaction?: DB,
  lease?: { id: string; token: string },
): Promise<number> {
  const db = transaction ?? prisma;
  const invoices = await db.invoice.findMany({
    where: {
      workspaceId: "local",
      ...(invoiceIds ? { id: { in: invoiceIds } } : { status: "PENDING" }),
      reviewStatus: "APPROVED",
    },
    include: { lineItems: true },
  });
  const siblingCache = new Map<string, typeof invoices>();
  const vendorRevisions = new Map<string, number>();
  let count = 0;
  for (const invoice of invoices) {
    if (!vendorRevisions.has(invoice.vendorId))
      vendorRevisions.set(
        invoice.vendorId,
        (await db.vendor.findUniqueOrThrow({ where: { id: invoice.vendorId } }))
          .auditRevision,
      );
    const date = invoice.billingDate ?? invoice.invoiceDate;
    const candidates = await db.contract.findMany({
      where: {
        vendorId: invoice.vendorId,
        workspaceId: "local",
        currency: invoice.currency,
        reviewStatus: "APPROVED",
        effectiveFrom: { lte: date },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: date } }],
      },
      orderBy: { version: "desc" },
    });
    // Multiple agreement families are ambiguous; never silently choose one.
    const families = new Set(candidates.map((c) => c.agreementKey));
    const contract = candidates[0];
    let warning: string | null = !contract
      ? "No approved contract covers this billing date and currency."
      : families.size > 1
        ? "Multiple agreements cover this invoice. Review agreement dates before auditing."
        : null;
    if (contract) {
      try {
        if (
          !ExtractedRulesSchema.safeParse(
            JSON.parse(contract.extractedRulesJson ?? ""),
          ).success
        )
          warning = "Contract rules are invalid; review the contract.";
      } catch {
        warning = "Contract rules are invalid; review the contract.";
      }
    }
    if (warning || !contract) {
      await db.invoice.update({
        where: { id: invoice.id },
        data: { auditWarning: warning, status: "BLOCKED" },
      });
      continue;
    }
    const scope = `${invoice.vendorId}:${invoice.billingPeriod}:${invoice.currency}`;
    let siblings = siblingCache.get(scope);
    if (!siblings)
      siblings = await db.invoice.findMany({
        where: {
          vendorId: invoice.vendorId,
          billingPeriod: invoice.billingPeriod,
          currency: invoice.currency,
          workspaceId: "local",
          reviewStatus: "APPROVED",
        },
        include: { lineItems: true },
        orderBy: { id: "asc" },
      });
    siblingCache.set(scope, siblings);
    const findings = runAudit(invoice, contract, siblings);
    const snapshot = JSON.stringify({
      invoice,
      siblings,
      contract,
    });
    const persist = async (tx: DB) => {
      if (
        lease &&
        !(await tx.job.findFirst({
          where: { id: lease.id, leaseToken: lease.token, status: "RUNNING" },
        }))
      )
        throw new Error("Job lease lost");
      const current = await tx.vendor.findUniqueOrThrow({
        where: { id: invoice.vendorId },
      });
      if (current.auditRevision !== vendorRevisions.get(invoice.vendorId))
        throw new Error("Audit inputs changed; retry required");
      const run = await tx.auditRun.create({
        data: {
          scopeKey: `${invoice.vendorId}:${invoice.billingPeriod}:${invoice.currency}`,
          inputHash: hash(snapshot),
          snapshotJson: snapshot,
        },
      });
      const seen: string[] = [];
      for (const f of findings) {
        const fp = fingerprint(f);
        const eh = evidenceHash(f);
        const existing = await tx.auditFinding.findUnique({
          where: { fingerprint: fp },
        });
        const { disputeDraft: _draft, resolved: _resolved, ...calculated } = f;
        const saved = await tx.auditFinding.upsert({
          where: { fingerprint: fp },
          create: {
            ...f,
            fingerprint: fp,
            ruleKey: ruleKey(f),
            evidenceHash: eh,
            lastSeenRunId: run.id,
          },
          update: {
            ...calculated,
            evidenceHash: eh,
            evidenceStale:
              existing?.evidenceStale ||
              (!!existing?.disputeDraft && existing.evidenceHash !== eh),
            supersededAt: null,
            lastSeenRunId: run.id,
            rowVersion:
              existing?.evidenceHash !== eh || existing?.supersededAt
                ? { increment: 1 }
                : undefined,
          },
        });
        seen.push(saved.id);
        await tx.findingObservation.create({
          data: {
            findingId: saved.id,
            runId: run.id,
            evidenceHash: eh,
            evidenceJson: JSON.stringify(f),
          },
        });
      }
      await tx.auditFinding.updateMany({
        where: {
          invoiceId: invoice.id,
          supersededAt: null,
          id: { notIn: seen },
        },
        data: { supersededAt: new Date(), rowVersion: { increment: 1 } },
      });
      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          status: findings.length ? "AUDITED" : "CLEAN",
          auditWarning: null,
        },
      });
      await tx.auditRun.update({
        where: { id: run.id },
        data: { status: "SUCCEEDED", completedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId: "worker",
          requestId: run.id,
          action: "AUDIT_COMPLETED",
          entityType: "Invoice",
          entityId: invoice.id,
          changesJson: JSON.stringify({ runId: run.id, findings: seen.length }),
        },
      });
    };
    if (transaction) await persist(transaction);
    else await prisma.$transaction(persist, { timeout: 15000 });
    count += findings.length;
  }
  return count;
}
