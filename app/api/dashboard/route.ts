import { connection } from "next/server";
import { withApi } from "@/lib/api";
import { Currency } from "@/lib/ingestion";
import { dashboardData } from "@/lib/dashboard";
import { readSettings } from "@/lib/settings";
import { isMockMode } from "@/lib/llm";
export const GET = withApi(async (req) => {
  await connection();
  const currency = Currency.parse(
    req.nextUrl.searchParams.get("currency") ?? "USD",
  );
  return {
    ...(await dashboardData(currency)),
    extractionMode: isMockMode() ? "mock" : readSettings().provider,
  };
});
