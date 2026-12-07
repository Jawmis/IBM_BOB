import { NextRequest, NextResponse } from "next/server";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export type Context = {
  workspaceId: string;
  actorId: string;
  requestId: string;
};
export function withApi(
  handler: (req: NextRequest, ctx: Context) => Promise<unknown>,
) {
  return async (req: NextRequest) => {
    try {
      const origin = req.headers.get("origin");
      if (
        origin &&
        origin !== new URL(req.url).origin &&
        new URL(origin).host !== req.headers.get("host")
      )
        throw new ApiError("Cross-origin requests are not allowed", 403);
      if (process.env.LOCAL_API_TOKEN) {
        const expected = Buffer.from(`Bearer ${process.env.LOCAL_API_TOKEN}`);
        const supplied = Buffer.from(req.headers.get("authorization") ?? "");
        if (
          expected.length !== supplied.length ||
          !timingSafeEqual(expected, supplied)
        )
          throw new ApiError("Authentication required", 401);
      }
      const data = await handler(req, {
        workspaceId: "local",
        actorId: "local-user",
        requestId: randomUUID(),
      });
      return data instanceof Response ? data : NextResponse.json({ data });
    } catch (e) {
      const message =
        e instanceof ZodError
          ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
          : e instanceof Error
            ? e.message
            : "Request failed";
      return NextResponse.json(
        { error: message },
        {
          status:
            e instanceof ApiError
              ? e.status
              : e instanceof ZodError || e instanceof SyntaxError
                ? 400
                : 500,
        },
      );
    }
  };
}
