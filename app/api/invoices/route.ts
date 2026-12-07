import { uploadHandler } from "@/lib/ingestion";
import { withApi } from "@/lib/api";
import prisma from "@/lib/prisma";
export const POST = uploadHandler("INVOICE");
export const GET = withApi(async () =>
  prisma.invoice.findMany({
    where: { workspaceId: "local" },
    include: { vendor: true },
    orderBy: { invoiceDate: "desc" },
  }),
);
