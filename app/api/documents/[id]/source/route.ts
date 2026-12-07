import prisma from "@/lib/prisma";
import { ApiError, withApi } from "@/lib/api";
import { storage } from "@/lib/storage";
import { NextRequest } from "next/server";
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return withApi(async () => {
    const doc = await prisma.document.findFirst({
      where: { id, workspaceId: "local" },
    });
    if (!doc) throw new ApiError("Document not found", 404);
    return new Response(new Uint8Array(await storage.get(doc.storageKey)), {
      headers: {
        "Content-Type":
          doc.mediaType === "application/pdf"
            ? "application/pdf"
            : "text/plain; charset=utf-8",
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(doc.originalName)}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
        "Cache-Control": "private, no-store",
      },
    });
  })(req);
}
