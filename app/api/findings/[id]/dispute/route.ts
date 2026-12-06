import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { callLLM } from "@/lib/llm";

function ok<T>(data: T) {
  return NextResponse.json({ data });
}
function err(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/** Format cents as a dollar string, e.g. 136875 → "$1,368.75" */
function formatDollars(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

/**
 * Build a professional dispute email template from finding data.
 * Used in mock mode — no LLM call required.
 */
function buildDisputeEmailTemplate(params: {
  vendorName: string;
  vendorEmail: string;
  invoiceNumber: string;
  billingPeriod: string;
  ruleType: string;
  overchargeCents: number;
  billedCents: number | null;
  expectedCents: number | null;
  citedClauseSection: string | null;
  citedClauseQuote: string | null;
  explanation: string;
}): string {
  const {
    vendorName,
    vendorEmail,
    invoiceNumber,
    billingPeriod,
    ruleType,
    overchargeCents,
    billedCents,
    expectedCents,
    citedClauseSection,
    citedClauseQuote,
    explanation,
  } = params;

  const overchargeStr = formatDollars(overchargeCents);
  const billedStr = billedCents !== null ? formatDollars(billedCents) : "N/A";
  const expectedStr =
    expectedCents !== null ? formatDollars(expectedCents) : "N/A";

  const ruleLabel: Record<string, string> = {
    RATE_CAP_EXCEEDED: "Rate Cap Exceeded",
    UNAPPLIED_VOLUME_DISCOUNT: "Unapplied Volume Discount",
    DUPLICATE_BILLING: "Duplicate Billing",
    UNAUTHORIZED_FEE: "Unauthorized Fee",
    LINE_MATH_MISMATCH: "Invoice Math Error",
  };

  const clauseSection =
    citedClauseSection && citedClauseSection !== "N/A"
      ? `\nContract Reference: ${citedClauseSection}`
      : "";

  const clauseQuote =
    citedClauseQuote &&
    citedClauseQuote !== "No matching approved fee found in contract."
      ? `\n"${citedClauseQuote}"`
      : "";

  return `Subject: Billing Dispute — Invoice ${invoiceNumber} — ${ruleLabel[ruleType] ?? ruleType}

To: ${vendorEmail}

Dear ${vendorName} Accounts Receivable Team,

We are writing to formally dispute a billing discrepancy identified on Invoice ${invoiceNumber} for billing period ${billingPeriod}.

ISSUE: ${ruleLabel[ruleType] ?? ruleType}
${explanation}

FINANCIAL IMPACT:
  Amount Billed:    ${billedStr}
  Amount Expected:  ${expectedStr}
  Overcharge:       ${overchargeStr}
${clauseSection}${clauseQuote}

Please issue a corrected invoice or credit memo for ${overchargeStr} at your earliest convenience. We request resolution within 30 days of this notice.

If you have questions or require supporting documentation, please contact us at your earliest convenience.

Sincerely,
Finance & Procurement Team`.trim();
}

/**
 * POST /api/findings/[id]/dispute
 *
 * Generates a dispute email draft for the given finding.
 * In mock mode: builds from a TypeScript template (no LLM).
 * In real LLM mode: calls the LLM to write prose (amounts pre-computed).
 */
export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;

    const finding = await prisma.auditFinding.findUnique({
      where: { id },
      include: {
        invoice: {
          include: { vendor: true },
        },
        lineItem: true,
        contract: true,
      },
    });

    if (!finding) return err(`Finding ${id} not found`, 404);

    const vendor = finding.invoice.vendor;
    const invoice = finding.invoice;

    // Build the template-string draft (always works, even in mock mode)
    const templateDraft = buildDisputeEmailTemplate({
      vendorName: vendor.name,
      vendorEmail: vendor.contactEmail ?? "billing@vendor.example",
      invoiceNumber: invoice.invoiceNumber,
      billingPeriod: invoice.billingPeriod,
      ruleType: finding.ruleType,
      overchargeCents: finding.overchargeCents,
      billedCents: finding.billedCents,
      expectedCents: finding.expectedCents,
      citedClauseSection: finding.citedClauseSection,
      citedClauseQuote: finding.citedClauseQuote,
      explanation: finding.explanation,
    });

    // In real LLM mode, ask LLM to improve the prose (but NOT recalculate amounts)
    const llmPrompt = `Rewrite the following dispute email to be more professional and concise.
DO NOT change any dollar amounts, invoice numbers, or contract clause references.
Return ONLY the final email text, no commentary.

DRAFT:
${templateDraft}`;

    let disputeDraft = templateDraft;
    try {
      const proposed = await callLLM(llmPrompt, templateDraft, "text");
      // A prose model must never change the deterministic financial evidence.
      const amounts: string[] = templateDraft.match(/\$[\d,]+\.\d{2}/g) ?? [];
      const proposedAmounts: string[] =
        proposed.match(/\$[\d,]+\.\d{2}/g) ?? [];
      if (
        proposed.includes(invoice.invoiceNumber) &&
        amounts.every((a) => proposedAmounts.includes(a)) &&
        proposedAmounts.every((a) => amounts.includes(a))
      )
        disputeDraft = proposed;
    } catch {
      /* The deterministic draft remains available during provider outages. */
    }

    // Persist and return
    const updated = await prisma.auditFinding.update({
      where: { id },
      data: { disputeDraft },
    });

    return ok({ disputeDraft, findingId: updated.id });
  } catch (e) {
    return err(
      e instanceof Error ? e.message : "Failed to generate dispute email",
      500,
    );
  }
}
