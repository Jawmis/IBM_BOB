import { NextRequest } from "next/server";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import prisma from "@/lib/prisma";
import { ApiError, withApi } from "@/lib/api";
import { draftFor, formatMoney } from "@/lib/disputes";
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return withApi(async (request, ctx) => {
    const f = await prisma.auditFinding.findFirst({
      where: { id, workspaceId: ctx.workspaceId },
      include: {
        invoice: { include: { vendor: true, document: true } },
        contract: true,
      },
    });
    if (!f) throw new ApiError("Finding not found", 404);
    const content = `# LedgerGuard evidence packet\n\nInvoice: ${f.invoice.invoiceNumber}\nVendor: ${f.invoice.vendor.name}\nContract: ${f.contract.title} (version ${f.contract.version})\nStatus: ${f.status}${f.supersededAt ? " - superseded" : ""}\nEvidence hash: ${f.evidenceHash}\nSource SHA-256: ${f.invoice.document?.sha256 ?? "Original unavailable - legacy/demo import"}\n\n## Financial evidence\n\nBilled: ${formatMoney(f.billedCents, f.invoice.currency)}\nExpected: ${formatMoney(f.expectedCents, f.invoice.currency)}\nVariance: ${formatMoney(f.overchargeCents, f.invoice.currency)}\n\n${f.explanation}\n\n## Contract citation\n\n${f.citedClauseSection ?? "Invoice evidence"}\n${f.citedClauseQuote ?? "No contract clause is required for this arithmetic or duplicate check."}\n\n## Dispute draft${f.evidenceStale ? " - NEEDS REVALIDATION" : ""}\n\n${f.disputeDraft ?? draftFor(f)}`;
    const format = request.nextUrl.searchParams.get("format") ?? "md";
    const headers = {
      "Content-Disposition": `attachment; filename="ledgerguard-${id}.${format === "pdf" ? "pdf" : "md"}"`,
      "Cache-Control": "private, no-store",
    };
    if (format !== "pdf")
      return new Response(content, {
        headers: { ...headers, "Content-Type": "text/markdown; charset=utf-8" },
      });
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    // Core PDF fonts cover Latin text; unsupported glyphs are represented visibly.
    const printable = (s: string) => {
      try {
        font.encodeText(s);
        return s;
      } catch {
        throw new ApiError(
          "This packet contains text unsupported by the PDF font. Download Markdown to preserve the exact text.",
          422,
        );
      }
    };
    let page = pdf.addPage([595, 842]);
    let y = 790;
    for (const raw of content.split("\n")) {
      const heading = raw.startsWith("#");
      const size = raw.startsWith("# ") ? 20 : heading ? 12 : 10;
      const words = printable(raw.replace(/^#+ /, "")).split(/\s+/);
      let line = "";
      const draw = (text: string) => {
        if (y < 60) {
          page = pdf.addPage([595, 842]);
          y = 790;
        }
        page.drawText(text, {
          x: 44,
          y,
          size,
          font: heading ? bold : font,
          color: rgb(0.09, 0.12, 0.1),
        });
        y -= size + 6;
      };
      for (const word of words) {
        if (font.widthOfTextAtSize(line + word, size) > 500 && line) {
          draw(line);
          line = "";
        }
        if (font.widthOfTextAtSize(word, size) > 500) {
          for (const c of word) {
            if (font.widthOfTextAtSize(line + c, size) > 500) {
              draw(line);
              line = "";
            }
            line += c;
          }
          line += " ";
        } else line += word + " ";
      }
      draw(line);
    }
    pdf.setTitle(`LedgerGuard - ${f.invoice.invoiceNumber}`);
    return new Response(new Uint8Array(await pdf.save()), {
      headers: { ...headers, "Content-Type": "application/pdf" },
    });
  })(req);
}
