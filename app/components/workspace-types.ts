import type { dashboardData } from "@/lib/dashboard";
import type {
  Document as StoredDocument,
  Job,
} from "@/app/generated/prisma/client";
export type Dashboard = Awaited<ReturnType<typeof dashboardData>> & {
  extractionMode: string;
};
export type Finding = Dashboard["findings"][number];
export type DocumentRecord = StoredDocument & {
  vendor: { name: string };
  jobs: Job[];
};
export const money = (value: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value / 100);
export const label = (value: string) =>
  value
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
export async function api<T = unknown>(
  url: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(url, options);
  const json = await response.json();
  if (!response.ok)
    throw new Error(json.error ?? `Request failed (${response.status})`);
  return json.data as T;
}
export const jsonRequest = (body: unknown, method = "POST"): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
