import prisma from "@/lib/prisma";
import { withApi } from "@/lib/api";
import { uploadHandler } from "@/lib/ingestion";
export const POST = uploadHandler("CONTRACT");
export const GET = withApi(async () =>
  prisma.contract.findMany({
    where: { workspaceId: "local" },
    include: { vendor: true },
    orderBy: { createdAt: "desc" },
  }),
);
