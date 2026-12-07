"use client";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "./Dialog";
import {
  api,
  jsonRequest,
  label,
  money,
  type Finding,
} from "./workspace-types";

export function EvidenceInspector({
  finding: f,
  close,
  refresh,
  onDirty,
}: {
  finding: Finding;
  close: () => void;
  refresh: () => Promise<unknown>;
  onDirty: (dirty: boolean) => void;
}) {
  const [draft, setDraft] = useState(f.disputeDraft ?? "");
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState("Saved");
  const [conflicted, setConflicted] = useState(false);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("invoice");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [history, setHistory] = useState<{
    logs: { id: string; action: string; createdAt: string }[];
  } | null>(null);
  const version = useRef(f.rowVersion);
  const saving = useRef(false);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!dirty) {
      version.current = f.rowVersion;
      setDraft(f.disputeDraft ?? "");
    }
  }, [f.rowVersion]); // Retain unsaved text on refresh/conflict.
  useEffect(() => {
    onDirty(dirty);
    const unload = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [dirty, onDirty]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        e.key === "e" &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) &&
        !target.isContentEditable
      ) {
        e.preventDefault();
        draftRef.current?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  async function save() {
    if (saving.current || !dirty || conflicted) return;
    const contentBeingSaved = draft;
    saving.current = true;
    setSaveState("Saving…");
    try {
      const updated = await api<Finding>(
        `/api/findings/${f.id}`,
        jsonRequest(
          { rowVersion: version.current, disputeDraft: draft },
          "PATCH",
        ),
      );
      version.current = updated.rowVersion;
      await refresh();
      if (latestDraft.current === contentBeingSaved) {
        setDirty(false);
        setSaveState("Saved");
      } else setSaveState("Unsaved changes");
    } catch (e) {
      setError((e as Error).message);
      setSaveState("Not saved — review conflict");
      setConflicted(true);
    } finally {
      saving.current = false;
    }
  }
  useEffect(() => {
    if (!dirty || conflicted) return;
    const timer = setInterval(() => {
      void save();
    }, 1000);
    return () => clearInterval(timer);
  }, [draft, dirty, conflicted]);
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const recovered = f.recoveries.reduce((s, r) => s + r.amountCents, 0);
  const remaining = Math.max(0, f.overchargeCents - recovered);
  const statusOptions: Record<string, string[]> = {
    FLAGGED: ["UNDER_REVIEW", "DISMISSED"],
    UNDER_REVIEW: ["FLAGGED", "DISPUTE_SENT", "DISMISSED"],
    DISPUTE_SENT: ["UNDER_REVIEW", "DISMISSED"],
    DISMISSED: ["UNDER_REVIEW"],
    RECOVERED: [],
  };
  async function changeStatus(status: string) {
    await action(async () => {
      const updated = await api<Finding>(
        `/api/findings/${f.id}`,
        jsonRequest({ rowVersion: version.current, status }, "PATCH"),
      );
      version.current = updated.rowVersion;
      await refresh();
    });
  }
  async function generate() {
    await action(async () => {
      const result = await api<{ disputeDraft: string; rowVersion: number }>(
        `/api/findings/${f.id}/dispute`,
        { method: "POST" },
      );
      setDraft(result.disputeDraft);
      version.current = result.rowVersion;
      await refresh();
    });
  }
  async function recover() {
    await action(async () => {
      if (!/^\d+(\.\d{1,2})?$/.test(amount))
        throw new Error(
          "Enter a positive amount with at most two decimal places",
        );
      const [whole, fraction = ""] = amount.split(".");
      const amountCents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
      await api(
        `/api/findings/${f.id}/recoveries`,
        jsonRequest({ rowVersion: version.current, amountCents, reference }),
      );
      setAmount("");
      setReference("");
      await refresh();
    });
  }
  async function download(format: "pdf" | "md") {
    await action(async () => {
      const response = await fetch(
        `/api/findings/${f.id}/packet?format=${format}`,
      );
      if (!response.ok) {
        const j = await response.json();
        throw new Error(j.error);
      }
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `ledgerguard-${f.invoice.invoiceNumber}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  async function copy() {
    await action(async () => {
      const html = `<div>${draft
        .split("\n")
        .map(
          (line) =>
            `<p>${line.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</p>`,
        )
        .join("")}</div>`;
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write)
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([html], { type: "text/html" }),
            "text/plain": new Blob([draft], { type: "text/plain" }),
          }),
        ]);
      else await navigator.clipboard.writeText(draft);
      setSaveState("Copied to clipboard");
    });
  }
  const docId =
    tab === "invoice" ? f.invoice.documentId : f.contract.documentId;
  return (
    <Dialog
      title={`${f.invoice.vendor.name} · ${f.invoice.invoiceNumber}`}
      close={close}
      wide
    >
      <div className="evidence-grid">
        <section className="source-pane">
          <div className="pane-heading">
            <div className="segmented">
              <button
                className={tab === "invoice" ? "selected" : ""}
                onClick={() => setTab("invoice")}
              >
                Invoice
              </button>
              <button
                className={tab === "contract" ? "selected" : ""}
                onClick={() => setTab("contract")}
              >
                Contract
              </button>
            </div>
            {docId && (
              <a
                href={`/api/documents/${docId}/source`}
                target="_blank"
                rel="noreferrer"
              >
                Open source ↗
              </a>
            )}
          </div>
          {docId ? (
            <iframe
              title={`Original ${tab}`}
              src={`/api/documents/${docId}/source`}
            />
          ) : (
            <div className="legacy-source">
              <span className="eyebrow">Original unavailable</span>
              <h3>
                {tab === "invoice" ? f.invoice.invoiceNumber : f.contract.title}
              </h3>
              <p className="muted">
                This record predates source storage or belongs to the generated
                benchmark. The original file is unavailable.
              </p>
              {tab === "contract" ? (
                <pre>{f.contract.rawText}</pre>
              ) : (
                <div className="rate-review">
                  <p>{f.lineItem?.description ?? f.explanation}</p>
                  {f.lineItem && (
                    <p className="numeric">
                      {f.lineItem.quantity} ×{" "}
                      {money(f.lineItem.unitPriceCents, f.invoice.currency)} ={" "}
                      {money(f.lineItem.lineTotalCents, f.invoice.currency)}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
        <section className="inspector-pane stack">
          <div>
            <div className="inline-fields">
              <span
                className={`badge ${f.supersededAt ? "neutral" : f.status === "RECOVERED" ? "green" : "coral"}`}
              >
                {f.supersededAt ? "Superseded" : label(f.status)}
              </span>
              <span className="fine muted">{label(f.severity)} severity</span>
            </div>
            <h2>{label(f.ruleType)}</h2>
            <p className="muted">
              {f.invoice.billingPeriod} · {f.invoice.currency} · Contract v
              {f.contract.version}
            </p>
          </div>
          {error && (
            <div role="alert" className="notice error">
              {error}
              <button className="text-button" onClick={() => setError("")}>
                Dismiss
              </button>
            </div>
          )}
          {conflicted && (
            <div className="notice amber">
              <p>
                Your text is still here. Choose how to resolve the save
                conflict.
              </p>
              <button
                className="text-button"
                onClick={() => {
                  version.current = f.rowVersion;
                  setConflicted(false);
                  setError("");
                }}
              >
                Keep my text and retry against latest
              </button>
              <button
                className="text-button"
                onClick={() => {
                  setDraft(f.disputeDraft ?? "");
                  setDirty(false);
                  version.current = f.rowVersion;
                  setConflicted(false);
                  setError("");
                  setSaveState("Saved");
                }}
              >
                Reload saved draft
              </button>
            </div>
          )}
          {f.evidenceStale && (
            <p className="notice amber">
              Financial evidence changed. Your draft is preserved. Verify its
              amounts and save it to acknowledge the current evidence.
            </p>
          )}
          <div className="math-breakdown">
            <div>
              <span>Billed</span>
              <strong className="numeric">
                {money(f.billedCents ?? 0, f.invoice.currency)}
              </strong>
            </div>
            <span>−</span>
            <div>
              <span>Expected</span>
              <strong className="numeric">
                {money(f.expectedCents ?? 0, f.invoice.currency)}
              </strong>
            </div>
            <span>=</span>
            <div>
              <span>Flagged variance</span>
              <strong className="numeric text-coral">
                {money(
                  (f.billedCents ?? 0) - (f.expectedCents ?? 0),
                  f.invoice.currency,
                )}
              </strong>
            </div>
          </div>
          <p className="body-copy">{f.explanation}</p>
          <div className="clause">
            <span className="eyebrow">
              Contract evidence · {f.citedClauseSection ?? "Invoice check"}
            </span>
            <blockquote>
              {f.citedClauseQuote ??
                "This check uses duplicate or arithmetic evidence from the invoice."}
            </blockquote>
            <p className="fine muted">
              {f.contract.title} · Effective{" "}
              {new Date(String(f.contract.effectiveFrom))
                .toISOString()
                .slice(0, 10)}
            </p>
          </div>
          <div className="workbench">
            <h3>Dispute workbench</h3>
            <ol className="status-stepper">
              {["FLAGGED", "UNDER_REVIEW", "DISPUTE_SENT", "RECOVERED"].map(
                (s, i) => (
                  <li className={f.status === s ? "current" : ""} key={s}>
                    <span>{i + 1}</span>
                    {label(s)}
                  </li>
                ),
              )}
            </ol>
            <div className="inline-fields">
              {(statusOptions[f.status] ?? []).map((s) => (
                <button
                  key={s}
                  className="button secondary small"
                  disabled={busy || dirty || !!f.supersededAt}
                  onClick={() => changeStatus(s)}
                >
                  {s === "DISPUTE_SENT" ? "Record dispute sent" : label(s)}
                </button>
              ))}
            </div>
            <p className="fine muted">
              Sending is recorded manually. No email is sent by LedgerGuard.
            </p>
            {!draft ? (
              <button
                className="button primary"
                disabled={busy || !!f.supersededAt}
                onClick={generate}
              >
                Prepare dispute draft
              </button>
            ) : (
              <>
                <label className="editor-label">
                  Email / memo{" "}
                  <span role="status" className="fine muted">
                    {saveState}
                  </span>
                  <textarea
                    ref={draftRef}
                    aria-label="Dispute draft"
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      setDirty(true);
                      setSaveState("Unsaved changes");
                    }}
                    className="draft-editor"
                    rows={13}
                  />
                </label>
                <div className="inline-fields">
                  <button
                    className="button primary"
                    disabled={busy || dirty}
                    onClick={copy}
                  >
                    Copy formatted
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy || !dirty}
                    onClick={save}
                  >
                    Save draft
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy || dirty}
                    onClick={() => download("pdf")}
                  >
                    PDF packet ↓
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy || dirty}
                    onClick={() => download("md")}
                  >
                    Markdown ↓
                  </button>
                </div>
              </>
            )}
            <div className="recovery-card">
              <div className="inline-fields">
                <h4>Confirmed recovery</h4>
                <strong className="numeric text-green">
                  {money(recovered, f.invoice.currency)}
                </strong>
              </div>
              <p className="fine muted">
                Remaining finding amount: {money(remaining, f.invoice.currency)}
                . Record a confirmed credit or refund, never an estimate.
              </p>
              {remaining > 0 && !f.supersededAt && (
                <>
                  <div className="two-columns">
                    <label>
                      Amount · {f.invoice.currency}
                      <input
                        inputMode="decimal"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="0.00"
                      />
                    </label>
                    <label>
                      Unique credit reference
                      <input
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="Credit memo / payment ID"
                      />
                    </label>
                  </div>
                  <button
                    className="button primary"
                    disabled={
                      busy || dirty || !amount || !reference || f.evidenceStale
                    }
                    onClick={recover}
                  >
                    Log recovered amount
                  </button>
                </>
              )}
            </div>
            <button
              className="text-button"
              onClick={() =>
                action(async () =>
                  setHistory(await api(`/api/findings/${f.id}`)),
                )
              }
            >
              View activity history
            </button>
            {history && (
              <ol className="activity-list">
                {history.logs.map((l) => (
                  <li key={l.id}>
                    <span>{label(l.action)}</span>
                    <time className="numeric muted">
                      {new Date(l.createdAt).toLocaleString()}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>
      </div>
    </Dialog>
  );
}
