export const formatMoney = (cents: number | null, currency: string) =>
  cents === null
    ? "N/A"
    : new Intl.NumberFormat("en-US", { style: "currency", currency }).format(
        cents / 100,
      );
export function draftFor(f: {
  ruleType: string;
  explanation: string;
  billedCents: number | null;
  expectedCents: number | null;
  overchargeCents: number;
  citedClauseSection: string | null;
  citedClauseQuote: string | null;
  invoice: {
    invoiceNumber: string;
    billingPeriod: string;
    currency: string;
    vendor: { name: string; contactEmail: string | null };
  };
}) {
  const inv = f.invoice;
  return `Subject: Billing review request - Invoice ${inv.invoiceNumber}\nTo: ${inv.vendor.contactEmail ?? "Vendor billing team"}\n\nDear ${inv.vendor.name} billing team,\n\nPlease review the following discrepancy on invoice ${inv.invoiceNumber} (${inv.billingPeriod}).\n\n${f.explanation}\n\nBilled: ${formatMoney(f.billedCents, inv.currency)}\nExpected: ${formatMoney(f.expectedCents, inv.currency)}\nFlagged variance: ${formatMoney(f.overchargeCents, inv.currency)}\nCurrency: ${inv.currency}\n\nContract reference: ${f.citedClauseSection ?? "Invoice arithmetic / duplicate evidence"}\n${f.citedClauseQuote ?? "See the attached invoice evidence."}\n\nPlease confirm the applicable terms and issue a corrected invoice or credit memo where appropriate.\n\nRegards,\nFinance & Procurement Team`;
}
