import prisma from "@/lib/prisma";
import { withApi } from "@/lib/api";
export const GET = withApi(async () =>
  prisma.job.findMany({
    where: { workspaceId: "local" },
    orderBy: { createdAt: "desc" },
    take: 100,
  }),
);
