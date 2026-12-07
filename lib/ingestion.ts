import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { ApiError, withApi } from "@/lib/api";
import { storage } from "@/lib/storage";
import { isMockMode } from "@/lib/llm";
import { readSettings } from "@/lib/settings";

export const Currency = z.enum(["USD", "EUR", "GBP"]);
export function uploadHandler(kind?: "CONTRACT" | "INVOICE") {
  return withApi(async (req) => {
    if (Number(req.headers.get("content-length") ?? 0) > 25 * 1024 * 1024)
      throw new ApiError(
        "Request exceeds 25 MB. Upload files individually.",
        413,
      );
    const form = await req.formData();
    const vendorId = z.string().min(1).parse(form.get("vendorId"));
    if (
      !(await prisma.vendor.findFirst({
        where: { id: vendorId, workspaceId: "local" },
      }))
    )
      throw new ApiError("Vendor not found", 404);
    const currency = Currency.parse(form.get("currency") ?? "USD");
    const files = form.getAll("file");
    const documentKind =
      kind ?? z.enum(["CONTRACT", "INVOICE"]).parse(form.get("kind"));
    if (!files.length || files.length > 20)
      throw new ApiError("Choose between 1 and 20 files");
    // Validate the full batch before creating any document/job records.
    for (const file of files)
      if (
        !(file instanceof File) ||
        !file.size ||
        file.size > 10 * 1024 * 1024 ||
        !/\.(pdf|txt|csv)$/i.test(file.name) ||
        (documentKind === "CONTRACT" && /\.csv$/i.test(file.name)) ||
        (documentKind === "INVOICE" && /\.txt$/i.test(file.name))
      )
        throw new ApiError(
          "Use nonempty PDF, CSV or TXT files, at most 10 MB each",
        );
    const result = [];
    for (const f of files) {
      const file = f as File;
      if (
        (documentKind === "CONTRACT" && /\.csv$/i.test(file.name)) ||
        (documentKind === "INVOICE" && /\.txt$/i.test(file.name))
      )
        throw new ApiError("Contracts accept PDF/TXT; invoices accept PDF/CSV");
      const saved = await storage.put(Buffer.from(await file.arrayBuffer()));
      const doc = await prisma.$transaction(async (tx) => {
        const existing = await tx.document.findUnique({
          where: {
            workspaceId_vendorId_kind_sha256: {
              workspaceId: "local",
              vendorId,
              kind: documentKind,
              sha256: saved.sha256,
            },
          },
          include: { jobs: true },
        });
        if (existing) return { document: existing, duplicate: true };
        const document = await tx.document.create({
          data: {
            vendorId,
            kind: documentKind,
            sha256: saved.sha256,
            storageKey: saved.key,
            originalName: file.name,
            mediaType: /\.pdf$/i.test(file.name)
              ? "application/pdf"
              : /\.csv$/i.test(file.name)
                ? "text/csv"
                : "text/plain",
            byteSize: file.size,
            currency,
            provider: isMockMode() ? "mock" : readSettings().provider,
          },
        });
        await tx.job.create({
          data: {
            documentId: document.id,
            kind: "EXTRACT",
            idempotencyKey: `extract:${document.id}:1`,
            payloadJson: "{}",
          },
        });
        return { document, duplicate: false };
      });
      result.push({
        documentId: doc.document.id,
        name: file.name,
        duplicate: doc.duplicate,
      });
    }
    return NextResponse.json({ data: result }, { status: 202 });
  });
}
