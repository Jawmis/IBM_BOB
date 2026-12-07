"use client";
import { useState } from "react";
import type { ExtractedRules, ParsedInvoice } from "@/lib/types";
import { Dialog } from "./Dialog";
import { api, jsonRequest, type DocumentRecord } from "./workspace-types";

export function ReviewDialog({
  doc,
  close,
  refresh,
}: {
  doc: DocumentRecord;
  close: () => void;
  refresh: () => Promise<unknown>;
}) {
  const [text, setText] = useState(doc.proposedDataJson ?? "{}");
  const [currency, setCurrency] = useState(doc.currency);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [agreement, setAgreement] = useState("primary");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  let rules: ExtractedRules | null = null;
  let invoices: ParsedInvoice[] = [];
  try {
    const parsed = JSON.parse(text);
    if (doc.kind === "CONTRACT" && Array.isArray(parsed.rateCards))
      rules = parsed;
    else if (Array.isArray(parsed)) invoices = parsed;
  } catch {}
  async function submit(action: "approve" | "reject") {
    setBusy(true);
    setError("");
    try {
      await api(
        `/api/documents/${doc.id}/review`,
        jsonRequest({
          action,
          reviewVersion: doc.reviewVersion,
          data: JSON.parse(text),
          currency,
          effectiveFrom: from || undefined,
          effectiveTo: to || undefined,
          agreementKey: agreement,
        }),
      );
      await refresh();
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Verify extracted data" close={close} wide>
      <div className="review-grid">
        <div className="source-pane">
          <div className="pane-heading">
            <span className="eyebrow">Original document</span>
            <a
              href={`/api/documents/${doc.id}/source`}
              target="_blank"
              rel="noreferrer"
            >
              Open original ↗
            </a>
          </div>
          {doc.mediaType === "application/pdf" ? (
            <iframe
              title="Original PDF"
              src={`/api/documents/${doc.id}/source`}
            />
          ) : (
            <pre>{doc.rawText ?? "Original text unavailable"}</pre>
          )}
        </div>
        <div className="dialog-body stack review-fields">
          <div>
            <span className="badge amber">Needs review</span>
            <h3>{doc.originalName}</h3>
            <p className="muted">
              {doc.provider === "mock"
                ? "Sample extraction — verify all values before approval."
                : "Verify amounts and clause references against the original."}
            </p>
            <p className="fine muted">
              Confidence: uncalibrated. Human verification required.
            </p>
          </div>
          {error && (
            <p role="alert" className="notice error">
              {error}
            </p>
          )}
          <label>
            Currency
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {["USD", "EUR", "GBP"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {doc.kind === "CONTRACT" && (
            <>
              <div className="two-columns">
                <label>
                  Effective from
                  <input
                    type="date"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                </label>
                <label>
                  Effective to · exclusive
                  <input
                    type="date"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Agreement family
                <input
                  value={agreement}
                  onChange={(e) => setAgreement(e.target.value)}
                />
              </label>
              <h4>Rate cards · integer cents</h4>
              {rules?.rateCards?.map((r, i) => (
                <div className="rate-review" key={i}>
                  <label>
                    SKU / role
                    <input
                      value={r.roleOrSku}
                      onChange={(e) => {
                        const next = JSON.parse(text);
                        next.rateCards[i].roleOrSku = e.target.value;
                        setText(JSON.stringify(next, null, 2));
                      }}
                    />
                  </label>
                  <label>
                    Unit cap in cents
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={r.maxUnitPriceCents}
                      onChange={(e) => {
                        const next = JSON.parse(text);
                        next.rateCards[i].maxUnitPriceCents = Number(
                          e.target.value,
                        );
                        setText(JSON.stringify(next, null, 2));
                      }}
                    />
                  </label>
                  <p className="fine muted">
                    {r.clauseSection}: {r.clauseQuote}
                  </p>
                </div>
              ))}
            </>
          )}
          {invoices.map((inv, i) => (
            <div className="rate-review" key={i}>
              <h4>{inv.invoiceNumber}</h4>
              <p className="fine muted">
                {inv.invoiceDate} · {inv.billingPeriod} · Total {inv.totalCents}{" "}
                cents
              </p>
              {inv.lineItems?.map((li, j) => (
                <div className="two-columns" key={j}>
                  <label>
                    {li.skuOrRole} · qty {li.quantity}
                    <input
                      aria-label={`${li.skuOrRole} unit price cents`}
                      type="number"
                      value={li.unitPriceCents}
                      onChange={(e) => {
                        const next = JSON.parse(text);
                        next[i].lineItems[j].unitPriceCents = Number(
                          e.target.value,
                        );
                        setText(JSON.stringify(next, null, 2));
                      }}
                    />
                  </label>
                  <label>
                    Line total cents
                    <input
                      type="number"
                      value={li.lineTotalCents}
                      onChange={(e) => {
                        const next = JSON.parse(text);
                        next[i].lineItems[j].lineTotalCents = Number(
                          e.target.value,
                        );
                        setText(JSON.stringify(next, null, 2));
                      }}
                    />
                  </label>
                </div>
              ))}
            </div>
          ))}
          <button
            className="text-button"
            onClick={() => setAdvanced(!advanced)}
          >
            {advanced ? "Hide" : "Edit"} all fields as structured JSON
          </button>
          {advanced && (
            <textarea
              aria-label="All extracted fields"
              className="code-editor"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={16}
            />
          )}
          <div className="inline-fields">
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => submit("reject")}
            >
              Reject extraction
            </button>
            <button
              className="button primary"
              disabled={busy}
              onClick={() => submit("approve")}
            >
              {busy ? "Saving…" : "Approve & audit"}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
