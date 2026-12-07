import { NextRequest } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { ApiError, withApi } from "@/lib/api";

const transitions: Record<string, string[]> = {
  FLAGGED: ["UNDER_REVIEW", "DISMISSED"],
  UNDER_REVIEW: ["FLAGGED", "DISPUTE_SENT", "DISMISSED"],
  DISPUTE_SENT: ["UNDER_REVIEW", "DISMISSED"],
  RECOVERED: [],
  DISMISSED: ["UNDER_REVIEW"],
};
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return withApi(async (request, ctx) => {
    const body = z
      .object({
        rowVersion: z.number().int().nonnegative(),
        status: z
          .enum(["FLAGGED", "UNDER_REVIEW", "DISPUTE_SENT", "DISMISSED"])
          .optional(),
        disputeDraft: z.string().max(50000).optional(),
      })
      .parse(await request.json());
    return prisma.$transaction(async (tx) => {
      const f = await tx.auditFinding.findFirst({
        where: { id, workspaceId: ctx.workspaceId },
      });
      if (!f) throw new ApiError("Finding not found", 404);
      if (f.rowVersion !== body.rowVersion)
        throw new ApiError(
          "This finding changed. Refresh and retry; your draft remains in the editor.",
          409,
        );
      if (f.supersededAt && body.status)
        throw new ApiError(
          "Superseded evidence cannot change workflow status",
          409,
        );
      if (
        body.status &&
        body.status !== f.status &&
        !transitions[f.status]?.includes(body.status)
      )
        throw new ApiError("Invalid status transition");
      if (
        body.status === "DISPUTE_SENT" &&
        (!f.disputeDraft || f.evidenceStale)
      )
        throw new ApiError(
          "Save a current evidence-reviewed draft before recording the dispute as sent",
        );
      if (body.disputeDraft !== undefined)
        await tx.disputeDraftVersion.create({
          data: {
            findingId: id,
            content: body.disputeDraft,
            evidenceHash: f.evidenceHash,
            actorId: ctx.actorId,
          },
        });
      const updated = await tx.auditFinding.update({
        where: { id },
        data: {
          ...(body.status
            ? {
                status: body.status,
                resolved: body.status === "DISMISSED",
                resolvedAt: body.status === "DISMISSED" ? new Date() : null,
              }
            : {}),
          ...(body.disputeDraft !== undefined
            ? { disputeDraft: body.disputeDraft, evidenceStale: false }
            : {}),
          rowVersion: { increment: 1 },
        },
      });
      await tx.auditLog.create({
        data: {
          ...ctx,
          action:
            body.disputeDraft !== undefined ? "DRAFT_EDITED" : "STATUS_CHANGED",
          entityType: "AuditFinding",
          entityId: id,
          changesJson: JSON.stringify({
            before: { status: f.status, rowVersion: f.rowVersion },
            after: { status: updated.status, rowVersion: updated.rowVersion },
          }),
        },
      });
      return updated;
    });
  })(req);
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return withApi(async () => {
    const finding = await prisma.auditFinding.findFirst({
      where: { id, workspaceId: "local" },
      include: {
        observations: { orderBy: { createdAt: "desc" } },
        draftVersions: { orderBy: { createdAt: "desc" } },
        recoveries: true,
      },
    });
    if (!finding) throw new ApiError("Finding not found", 404);
    const logs = await prisma.auditLog.findMany({
      where: { entityId: id, workspaceId: "local" },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return { finding, logs };
  })(req);
}
