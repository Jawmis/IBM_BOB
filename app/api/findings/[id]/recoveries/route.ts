import { NextRequest } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { ApiError, withApi } from "@/lib/api";
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return withApi(async (request, ctx) => {
    const body = z
      .object({
        amountCents: z.number().int().positive().max(2147483647),
        reference: z.string().trim().min(1).max(200),
        rowVersion: z.number().int(),
      })
      .parse(await request.json());
    return prisma.$transaction(async (tx) => {
      const f = await tx.auditFinding.findFirst({
        where: { id, workspaceId: ctx.workspaceId },
        include: { invoice: true, recoveries: true },
      });
      if (!f) throw new ApiError("Finding not found", 404);
      const existing = await tx.recovery.findUnique({
        where: {
          workspaceId_reference: {
            workspaceId: ctx.workspaceId,
            reference: body.reference,
          },
        },
      });
      if (existing) {
        if (
          existing.findingId === id &&
          existing.amountCents === body.amountCents
        )
          return existing;
        throw new ApiError("This recovery reference is already recorded", 409);
      }
      if (f.rowVersion !== body.rowVersion || f.supersededAt || f.evidenceStale)
        throw new ApiError(
          "Review the latest evidence before recording recovery",
          409,
        );
      const recovered = f.recoveries.reduce((s, r) => s + r.amountCents, 0);
      if (recovered + body.amountCents > f.overchargeCents)
        throw new ApiError("Recovery exceeds the remaining finding amount");
      // Never record more credits across findings than the invoice actually billed.
      const invoiceRecovered = await tx.recovery.aggregate({
        where: { invoiceId: f.invoiceId },
        _sum: { amountCents: true },
      });
      if (
        (invoiceRecovered._sum.amountCents ?? 0) + body.amountCents >
        f.invoice.totalCents
      )
        throw new ApiError("Total recovery exceeds the invoice amount");
      const recovery = await tx.recovery.create({
        data: {
          findingId: id,
          invoiceId: f.invoiceId,
          amountCents: body.amountCents,
          currency: f.invoice.currency,
          reference: body.reference,
          actorId: ctx.actorId,
        },
      });
      const complete = recovered + body.amountCents === f.overchargeCents;
      await tx.auditFinding.update({
        where: { id },
        data: {
          status: complete ? "RECOVERED" : "DISPUTE_SENT",
          resolved: complete,
          resolvedAt: complete ? new Date() : null,
          rowVersion: { increment: 1 },
        },
      });
      await tx.auditLog.create({
        data: {
          ...ctx,
          action: "RECOVERY_RECORDED",
          entityType: "AuditFinding",
          entityId: id,
          changesJson: JSON.stringify({
            recoveryId: recovery.id,
            amountCents: body.amountCents,
            currency: recovery.currency,
          }),
        },
      });
      return recovery;
    });
  })(req);
}
