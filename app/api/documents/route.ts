import prisma from "@/lib/prisma";
import { withApi } from "@/lib/api";
import { uploadHandler } from "@/lib/ingestion";
export const POST = uploadHandler();
export const GET = withApi(async () =>
  prisma.document.findMany({
    where: { workspaceId: "local" },
    include: { vendor: true, jobs: { orderBy: { createdAt: "desc" } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  }),
);
