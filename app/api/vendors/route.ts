import { z } from "zod";
import prisma from "@/lib/prisma";
import { withApi } from "@/lib/api";
export const GET = withApi(async (_req, ctx) =>
  prisma.vendor.findMany({
    where: { workspaceId: ctx.workspaceId },
    orderBy: { name: "asc" },
  }),
);
export const POST = withApi(async (req, ctx) => {
  const body = z
    .object({
      name: z.string().trim().min(1).max(200),
      contactEmail: z.email().optional(),
    })
    .parse(await req.json());
  return prisma.$transaction(async (tx) => {
    const vendor = await tx.vendor.create({
      data: { ...body, workspaceId: ctx.workspaceId },
    });
    await tx.auditLog.create({
      data: {
        ...ctx,
        action: "VENDOR_CREATED",
        entityType: "Vendor",
        entityId: vendor.id,
        changesJson: JSON.stringify(body),
      },
    });
    return vendor;
  });
});
