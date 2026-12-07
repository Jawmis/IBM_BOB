import { z } from "zod";

// ---------------------------------------------------------------------------
// Extracted contract rule schemas
// ---------------------------------------------------------------------------

export const RateCardSchema = z.object({
  roleOrSku: z.string(),
  maxUnitPriceCents: z.number().int().nonnegative().max(2147483647),
  unit: z.string(),
  clauseSection: z.string(),
  clauseQuote: z.string(),
});
export type RateCard = z.infer<typeof RateCardSchema>;

export const VolumeDiscountSchema = z.object({
  minMonthlySpendCents: z.number().int(),
  discountPercent: z.number().min(0).max(100),
  clauseSection: z.string(),
  clauseQuote: z.string(),
});
export type VolumeDiscount = z.infer<typeof VolumeDiscountSchema>;

export const PaymentTermsSchema = z.object({
  netDays: z.number().int(),
  lateFeeCapPercent: z.number().optional(),
  clauseSection: z.string(),
});
export type PaymentTerms = z.infer<typeof PaymentTermsSchema>;

export const ExtractedRulesSchema = z.object({
  rateCards: z.array(RateCardSchema),
  volumeDiscounts: z.array(VolumeDiscountSchema),
  allowedFees: z.array(z.string()),
  paymentTerms: PaymentTermsSchema.optional(),
});
export type ExtractedRules = z.infer<typeof ExtractedRulesSchema>;

// ---------------------------------------------------------------------------
// Invoice / line item shapes used by the audit engine (plain objects, not Prisma)
// ---------------------------------------------------------------------------

export interface AuditLineItem {
  id: string;
  invoiceId: string;
  skuOrRole: string;
  description: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface AuditInvoice {
  id: string;
  vendorId: string;
  invoiceNumber: string;
  invoiceDate: Date;
  billingPeriod: string;
  subtotalCents: number;
  totalCents: number;
  status: string;
  rawSource: string;
  lineItems: AuditLineItem[];
}

export interface AuditContract {
  id: string;
  vendorId: string;
  title: string;
  effectiveDate: Date;
  expiryDate?: Date | null;
  rawText: string;
  extractedRulesJson: string | null;
}

// ---------------------------------------------------------------------------
// Finding output shape returned by rule functions
// ---------------------------------------------------------------------------

export type RuleType =
  | "RATE_CAP_EXCEEDED"
  | "UNAPPLIED_VOLUME_DISCOUNT"
  | "DUPLICATE_BILLING"
  | "UNAUTHORIZED_FEE"
  | "LINE_MATH_MISMATCH";

export type Severity = "HIGH" | "MEDIUM" | "LOW";

export interface AuditFindingInput {
  invoiceId: string;
  lineItemId: string | null;
  contractId: string;
  ruleType: RuleType;
  severity: Severity;
  expectedCents: number | null;
  billedCents: number | null;
  overchargeCents: number;
  citedClauseSection: string | null;
  citedClauseQuote: string | null;
  explanation: string;
  disputeDraft: string | null;
  resolved: boolean;
}

// ---------------------------------------------------------------------------
// Parsed invoice schema (used by extractor layer)
// ---------------------------------------------------------------------------

export const ParsedLineItemSchema = z
  .object({
    skuOrRole: z.string(),
    description: z.string(),
    quantity: z.number().finite().nonnegative(),
    unitPriceCents: z.number().int().nonnegative().max(2147483647),
    lineTotalCents: z.number().int().nonnegative().max(2147483647),
  })
  .refine(
    (li) => li.quantity * li.unitPriceCents <= 2147483647,
    "Extended line amount exceeds the supported limit",
  );
export type ParsedLineItem = z.infer<typeof ParsedLineItemSchema>;

export const ParsedInvoiceSchema = z
  .object({
    invoiceNumber: z.string().trim().min(1).max(200),
    invoiceDate: z.iso.date(),
    billingPeriod: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    subtotalCents: z.number().int().nonnegative().max(2147483647),
    totalCents: z.number().int().nonnegative().max(2147483647),
    lineItems: z.array(ParsedLineItemSchema).min(1).max(10000),
  })
  .refine(
    (inv) =>
      inv.lineItems.reduce((sum, li) => sum + li.lineTotalCents, 0) <=
      2147483647,
    "Sum of line totals exceeds the supported limit",
  );
export type ParsedInvoice = z.infer<typeof ParsedInvoiceSchema>;
