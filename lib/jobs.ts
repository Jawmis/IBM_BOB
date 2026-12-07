import prisma from "@/lib/prisma";
import { randomUUID } from "node:crypto";
import { storage } from "@/lib/storage";
import {
  parseInvoiceCSV,
  parseInvoicePDF,
  extractPdfTextFromBuffer,
} from "@/lib/extractor/invoice";
import { extractContractRules } from "@/lib/extractor/contract";
import { runAndPersistAudit } from "@/lib/audit-runner";

export async function processNextJob() {
  const now = new Date();
  const job = await prisma.$transaction(async (tx) => {
    await tx.job.updateMany({
      where: {
        status: "RUNNING",
        leaseExpiresAt: { lt: now },
        attempt: { gte: 3 },
      },
      data: {
        status: "FAILED",
        error: "Worker interrupted repeatedly. Retry this job.",
        leaseToken: null,
      },
    });
    const next = await tx.job.findFirst({
      where: {
        OR: [
          {
            status: { in: ["QUEUED", "RETRY_WAIT"] },
            availableAt: { lte: now },
          },
          {
            status: "RUNNING",
            leaseExpiresAt: { lt: now },
            attempt: { lt: 3 },
          },
        ],
      },
      orderBy: { createdAt: "asc" },
    });
    if (!next) return null;
    return tx.job.update({
      where: { id: next.id },
      data: {
        status: "RUNNING",
        attempt: { increment: 1 },
        leaseToken: randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 120000),
        heartbeatAt: now,
      },
    });
  });
  if (!job) return false;
  const where = { id: job.id, leaseToken: job.leaseToken, status: "RUNNING" };
  const heartbeat = setInterval(() => {
    void prisma.job
      .updateMany({
        where,
        data: {
          heartbeatAt: new Date(),
          leaseExpiresAt: new Date(Date.now() + 120000),
        },
      })
      .catch(() => {});
  }, 15000);
  const stage = async (stage: string, progress: number) => {
    if (
      !(await prisma.job.updateMany({ where, data: { stage, progress } })).count
    )
      throw new Error("Job lease lost");
  };
  try {
    if (job.kind === "EXTRACT") {
      const doc = await prisma.document.findUniqueOrThrow({
        where: { id: job.documentId! },
        include: { vendor: true },
      });
      await stage("EXTRACTING", 20);
      const bytes = await storage.get(doc.storageKey);
      const text =
        doc.mediaType === "application/pdf"
          ? await extractPdfTextFromBuffer(bytes)
          : bytes.toString("utf8");
      if (!text.trim())
        throw new Error(
          "No readable text found. Upload a text-based PDF or CSV instead of a scan.",
        );
      const proposed =
        doc.kind === "CONTRACT"
          ? await extractContractRules(text, doc.vendor.name)
          : doc.mediaType === "application/pdf"
            ? [await parseInvoicePDF(bytes)]
            : parseInvoiceCSV(text);
      await stage("VALIDATING", 70);
      await prisma.$transaction(async (tx) => {
        if (!(await tx.job.findFirst({ where })))
          throw new Error("Job lease lost");
        await tx.document.update({
          where: { id: doc.id },
          data: {
            rawText: text,
            proposedDataJson: JSON.stringify(proposed),
            reviewStatus: "NEEDS_REVIEW",
            confidence: null,
            confidenceBasis:
              "Uncalibrated. Verify financial values against the original before approval.",
          },
        });
        await tx.job.update({
          where: { id: job.id },
          data: {
            status: "SUCCEEDED",
            stage: "NEEDS_REVIEW",
            progress: 100,
            resultJson: JSON.stringify({ documentId: doc.id }),
            completedAt: new Date(),
            leaseToken: null,
          },
        });
      });
    } else if (job.kind === "AUDIT") {
      await stage("AUDITING", 30);
      const payload = JSON.parse(job.payloadJson) as { vendorId: string };
      const invoices = await prisma.invoice.findMany({
        where: {
          vendorId: payload.vendorId,
          workspaceId: job.workspaceId,
          reviewStatus: "APPROVED",
        },
        select: { id: true },
      });
      const findingsCreated = await runAndPersistAudit(
        invoices.map((i) => i.id),
        undefined,
        { id: job.id, token: job.leaseToken! },
      );
      await prisma.job.updateMany({
        where,
        data: {
          status: "SUCCEEDED",
          stage: "COMPLETE",
          progress: 100,
          resultJson: JSON.stringify({ findingsCreated }),
          completedAt: new Date(),
          leaseToken: null,
        },
      });
    } else throw new Error("Unknown job kind");
  } catch (e) {
    const error = e instanceof Error ? e.message : "Processing failed";
    await prisma.job.updateMany({
      where,
      data: {
        status: job.attempt >= job.maxAttempts ? "FAILED" : "RETRY_WAIT",
        error,
        leaseToken: null,
        availableAt: new Date(Date.now() + job.attempt * 2000),
      },
    });
  } finally {
    clearInterval(heartbeat);
  }
  return true;
}
