import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { ApiError, withApi } from "@/lib/api";
import { draftFor } from "@/lib/disputes";
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return withApi(async (_request, ctx) =>
    prisma.$transaction(async (tx) => {
      const f = await tx.auditFinding.findFirst({
        where: { id, workspaceId: ctx.workspaceId },
        include: { invoice: { include: { vendor: true } } },
      });
      if (!f) throw new ApiError("Finding not found", 404);
      if (f.overchargeCents <= 0)
        throw new ApiError(
          "This arithmetic finding has no overcharge to dispute. Review it as an informational discrepancy.",
        );
      if (f.disputeDraft)
        return {
          disputeDraft: f.disputeDraft,
          rowVersion: f.rowVersion,
          preserved: true,
        };
      if (f.supersededAt)
        throw new ApiError("This finding has been superseded", 409);
      const disputeDraft = draftFor(f);
      await tx.disputeDraftVersion.create({
        data: {
          findingId: id,
          content: disputeDraft,
          evidenceHash: f.evidenceHash,
          actorId: ctx.actorId,
        },
      });
      const updated = await tx.auditFinding.update({
        where: { id },
        data: {
          disputeDraft,
          evidenceStale: false,
          rowVersion: { increment: 1 },
        },
      });
      await tx.auditLog.create({
        data: {
          ...ctx,
          action: "DRAFT_GENERATED",
          entityType: "AuditFinding",
          entityId: id,
          changesJson: JSON.stringify({ evidenceHash: f.evidenceHash }),
        },
      });
      return { disputeDraft, rowVersion: updated.rowVersion };
    }),
  )(req);
}
