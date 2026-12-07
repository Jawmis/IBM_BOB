import { z } from "zod";
import { withApi, ApiError } from "@/lib/api";
import { readSettings, writeSettings } from "@/lib/settings";
import prisma from "@/lib/prisma";
export const GET = withApi(async () => {
  const s = readSettings();
  return {
    provider: s.provider,
    openaiConfigured: !!s.openaiKey,
    geminiConfigured: !!s.geminiKey,
  };
});
export const POST = withApi(async (req, ctx) => {
  const body = z
    .object({
      provider: z.enum(["mock", "openai", "gemini"]),
      apiKey: z.string().max(1000).optional(),
    })
    .parse(await req.json());
  const previous = readSettings();
  const next = { ...previous, provider: body.provider };
  if (body.apiKey?.trim()) {
    if (body.provider === "openai") next.openaiKey = body.apiKey.trim();
    if (body.provider === "gemini") next.geminiKey = body.apiKey.trim();
  }
  if (
    (next.provider === "openai" && !next.openaiKey) ||
    (next.provider === "gemini" && !next.geminiKey)
  )
    throw new ApiError("Enter an API key to enable this provider");
  writeSettings(next);
  await prisma.auditLog.create({
    data: {
      ...ctx,
      action: "AI_SETTINGS_CHANGED",
      entityType: "Settings",
      entityId: "ai",
      changesJson: JSON.stringify({ provider: body.provider }),
    },
  });
  return { provider: next.provider };
});
