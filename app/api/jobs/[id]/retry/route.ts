import prisma from "@/lib/prisma";
import { ApiError, withApi } from "@/lib/api";
import { NextRequest } from "next/server";
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return withApi(async () => {
    const result = await prisma.job.updateMany({
      where: {
        id,
        workspaceId: "local",
        status: { in: ["FAILED", "RETRY_WAIT"] },
      },
      data: {
        status: "QUEUED",
        attempt: 0,
        error: null,
        availableAt: new Date(),
        leaseToken: null,
      },
    });
    if (!result.count)
      throw new ApiError("Only failed jobs can be retried", 409);
    return { queued: true };
  })(req);
}
