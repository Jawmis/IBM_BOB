import { NextRequest } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { ApiError, withApi } from "@/lib/api";
import { Currency } from "@/lib/ingestion";
import { ExtractedRulesSchema, ParsedInvoiceSchema } from "@/lib/types";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return withApi(async (request, ctx) => {
    const body = z
      .object({
        action: z.enum(["approve", "reject"]),
        reviewVersion: z.number().int(),
        data: z.unknown(),
        currency: Currency,
        effectiveFrom: z.iso.date().optional(),
        effectiveTo: z.iso.date().optional(),
        agreementKey: z.string().trim().min(1).max(100).default("primary"),
      })
      .parse(await request.json());
    return prisma.$transaction(
      async (tx) => {
        const doc = await tx.document.findFirst({
          where: { id, workspaceId: ctx.workspaceId },
        });
        if (!doc) throw new ApiError("Document not found", 404);
        if (
          doc.reviewStatus !== "NEEDS_REVIEW" ||
          doc.reviewVersion !== body.reviewVersion
        )
          throw new ApiError(
            "Review changed or is already approved. Refresh before continuing.",
            409,
          );
        if (body.action === "reject") {
          await tx.document.update({
            where: { id },
            data: {
              reviewStatus: "REJECTED",
              reviewVersion: { increment: 1 },
              reviewedBy: ctx.actorId,
              reviewedAt: new Date(),
            },
          });
        } else {
          if (doc.kind === "CONTRACT") {
            const rules = ExtractedRulesSchema.parse(body.data);
            if (!body.effectiveFrom)
              throw new ApiError("Contract start date is required");
            if (body.effectiveTo && body.effectiveTo <= body.effectiveFrom)
              throw new ApiError(
                "Contract end date must follow its start date",
              );
            const version =
              (
                await tx.contract.aggregate({
                  where: {
                    vendorId: doc.vendorId,
                    agreementKey: body.agreementKey,
                  },
                  _max: { version: true },
                })
              )._max.version ?? 0;
            await tx.contract.create({
              data: {
                vendorId: doc.vendorId,
                documentId: doc.id,
                title: doc.originalName,
                rawText: doc.rawText ?? "",
                extractedRulesJson: JSON.stringify(rules),
                effectiveDate: new Date(body.effectiveFrom),
                effectiveFrom: new Date(body.effectiveFrom),
                effectiveTo: body.effectiveTo
                  ? new Date(body.effectiveTo)
                  : null,
                currency: body.currency,
                version: version + 1,
                agreementKey: body.agreementKey,
                reviewStatus: "APPROVED",
                approvedAt: new Date(),
              },
            });
          } else {
            const invoices = z
              .array(ParsedInvoiceSchema)
              .min(1)
              .max(1000)
              .parse(body.data);
            for (const [index, invoice] of invoices.entries()) {
              await tx.invoice.create({
                data: {
                  vendorId: doc.vendorId,
                  documentId: id,
                  sourceKey: String(index),
                  invoiceNumber: invoice.invoiceNumber,
                  invoiceDate: new Date(invoice.invoiceDate),
                  billingDate: new Date(invoice.invoiceDate),
                  billingPeriod: invoice.billingPeriod,
                  subtotalCents: invoice.subtotalCents,
                  totalCents: invoice.totalCents,
                  currency: body.currency,
                  rawSource: doc.originalName,
                  reviewStatus: "APPROVED",
                  lineItems: { create: invoice.lineItems },
                },
              });
            }
          }
          await tx.document.update({
            where: { id },
            data: {
              approvedDataJson: JSON.stringify(body.data),
              reviewStatus: "APPROVED",
              currency: body.currency,
              reviewVersion: { increment: 1 },
              reviewedBy: ctx.actorId,
              reviewedAt: new Date(),
              effectiveFrom: body.effectiveFrom
                ? new Date(body.effectiveFrom)
                : null,
              effectiveTo: body.effectiveTo ? new Date(body.effectiveTo) : null,
            },
          });
          await tx.job.create({
            data: {
              documentId: id,
              kind: "AUDIT",
              stage: "AUDITING",
              idempotencyKey: `audit:approval:${id}:${doc.reviewVersion}`,
              payloadJson: JSON.stringify({ vendorId: doc.vendorId }),
            },
          });
        }
        await tx.vendor.update({
          where: { id: doc.vendorId },
          data: { auditRevision: { increment: 1 } },
        });
        await tx.auditLog.create({
          data: {
            ...ctx,
            action:
              body.action === "approve"
                ? "EXTRACTION_APPROVED"
                : "EXTRACTION_REJECTED",
            entityType: "Document",
            entityId: id,
            changesJson: JSON.stringify({
              reviewVersion: doc.reviewVersion,
              data: body.data,
            }),
          },
        });
        return {
          documentId: id,
          status: body.action === "approve" ? "APPROVED" : "REJECTED",
        };
      },
      { timeout: 15000 },
    );
  })(req);
}
