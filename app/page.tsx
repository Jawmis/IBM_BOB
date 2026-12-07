"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import {
  api,
  label,
  money,
  type Dashboard,
  type DocumentRecord,
} from "./components/workspace-types";
import { Trend } from "./components/Trend";
import { IngestionDialog } from "./components/IngestionDialog";
import { ReviewDialog } from "./components/ReviewDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import { EvidenceInspector } from "./components/EvidenceInspector";
import { AnimatedMoney } from "./components/AnimatedMoney";

export default function Workspace() {
  const [currency, setCurrency] = useState("USD");
  const [view, setView] = useState<"findings" | "documents">("findings");
  const [vendor, setVendor] = useState("all");
  const [rule, setRule] = useState("all");
  const [severity, setSeverity] = useState("all");
  const [status, setStatus] = useState("active");
  const [month, setMonth] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [ascending, setAscending] = useState(false);
  const [upload, setUpload] = useState(false);
  const [review, setReview] = useState<DocumentRecord | null>(null);
  const [settings, setSettings] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dark, setDark] = useState(false);
  const { data, error, mutate } = useSWR<Dashboard>(
    `/api/dashboard?currency=${currency}`,
    api,
    { refreshInterval: 3000, revalidateOnFocus: true },
  );
  const { data: documents = [], mutate: refreshDocuments } = useSWR<
    DocumentRecord[]
  >("/api/documents", api, { refreshInterval: 2000 });
  const { data: vendors = [], mutate: refreshVendors } = useSWR<
    { id: string; name: string }[]
  >("/api/vendors", api);
  const refresh = useCallback(async () => {
    await Promise.all([mutate(), refreshDocuments(), refreshVendors()]);
  }, [mutate, refreshDocuments, refreshVendors]);
  useEffect(() => {
    try {
      const d = localStorage.getItem("ledgerguard-theme") === "dark";
      setDark(d);
      document.documentElement.dataset.theme = d ? "dark" : "light";
    } catch {}
  }, []);
  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    try {
      localStorage.setItem("ledgerguard-theme", next ? "dark" : "light");
    } catch {}
  }
  const visible = useMemo(
    () =>
      (data?.findings ?? [])
        .filter(
          (f) =>
            (vendor === "all" || f.invoice.vendorId === vendor) &&
            (rule === "all" || f.ruleType === rule) &&
            (severity === "all" || f.severity === severity) &&
            (month === "all" || f.invoice.billingPeriod === month) &&
            (status === "all" || status === "superseded"
              ? status === "all" || !!f.supersededAt
              : status === "active"
                ? !f.supersededAt &&
                  !["RECOVERED", "DISMISSED"].includes(f.status)
                : !f.supersededAt && f.status === status),
        )
        .sort((a, b) =>
          ascending
            ? a.overchargeCents - b.overchargeCents
            : b.overchargeCents - a.overchargeCents,
        ),
    [data, vendor, rule, severity, month, status, ascending],
  );
  const selected = data?.findings.find((f) => f.id === selectedId);
  const select = useCallback(
    (id: string | null) => {
      if (
        dirty &&
        !window.confirm(
          "Your draft has unsaved changes. Leave this finding without saving?",
        )
      )
        return;
      setDirty(false);
      setSelectedId(id);
    },
    [dirty],
  );
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        target.isContentEditable ||
        !["j", "k"].includes(e.key) ||
        !visible.length ||
        upload ||
        review ||
        settings
      )
        return;
      e.preventDefault();
      const i = visible.findIndex((f) => f.id === selectedId);
      select(
        visible[
          Math.max(
            0,
            Math.min(visible.length - 1, i + (e.key === "j" ? 1 : -1)),
          )
        ].id,
      );
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [visible, selectedId, select, upload, review, settings]);
  async function demo() {
    if (busy) return;
    setBusy(true);
    setActionError("");
    try {
      const result = await api<{ message: string }>("/api/demo/seed", {
        method: "POST",
      });
      setNotice(result.message);
      await refresh();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function retry(jobId: string) {
    try {
      await api(`/api/jobs/${jobId}/retry`, { method: "POST" });
      await refreshDocuments();
    } catch (e) {
      setActionError((e as Error).message);
    }
  }
  const pending = documents.filter((d) => d.reviewStatus === "NEEDS_REVIEW");
  const running = documents.filter((d) =>
    d.jobs.some((j) => ["QUEUED", "RUNNING", "RETRY_WAIT"].includes(j.status)),
  ).length;
  return (
    <div className="workspace-shell">
      <header className="workspace-header">
        <a className="brand" href="#">
          <span className="brand-symbol">
            L<span>↗</span>
          </span>
          LedgerGuard<span className="workspace-tag">Workspace</span>
        </a>
        <nav aria-label="Workspace">
          <button
            className={view === "findings" ? "nav-active" : ""}
            onClick={() => setView("findings")}
          >
            Overview
          </button>
          <button
            className={view === "documents" ? "nav-active" : ""}
            onClick={() => setView("documents")}
          >
            Documents
            {pending.length > 0 && (
              <span className="count">{pending.length}</span>
            )}
          </button>
        </nav>
        <div className="header-actions">
          <button
            className={`environment-pill ${data?.extractionMode === "mock" ? "mock" : ""}`}
            onClick={() => setSettings(true)}
          >
            <span />
            {!data
              ? "Connecting…"
              : data.extractionMode === "mock"
                ? "Mock AI mode"
                : `Live: ${label(data.extractionMode)}`}
          </button>
          <button
            className="icon-button"
            onClick={toggleTheme}
            aria-label={dark ? "Use light theme" : "Use dark theme"}
          >
            {dark ? "☀" : "◐"}
          </button>
          <button className="button primary" onClick={() => setUpload(true)}>
            ＋ Add documents
          </button>
        </div>
      </header>
      <main className="workspace-main">
        <div className="page-top">
          <div>
            <p className="eyebrow">Spend assurance</p>
            <h1>
              {view === "findings"
                ? "Every charge. Accounted for."
                : "Your evidence, organized."}
            </h1>
            <p className="muted">
              {view === "findings"
                ? "Find billing leakage. Verify the evidence. Recover with confidence."
                : "Original files, extraction review, and background audit progress."}
            </p>
          </div>
          <div className="inline-fields">
            <select
              aria-label="Reporting currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {["USD", "EUR", "GBP"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <button className="button secondary" disabled={busy} onClick={demo}>
              {busy ? "Adding benchmark…" : "Load demo"}
            </button>
          </div>
        </div>
        {(error || actionError) && (
          <div role="alert" className="notice error">
            {actionError || error.message}
            <button
              className="text-button"
              onClick={() => {
                setActionError("");
                void refresh();
              }}
            >
              Retry
            </button>
          </div>
        )}
        {notice && (
          <div role="status" className="notice success">
            {notice}
            <button
              className="icon-button"
              aria-label="Dismiss notification"
              onClick={() => setNotice("")}
            >
              ×
            </button>
          </div>
        )}
        {(pending.length > 0 || running > 0) && (
          <button
            className="review-banner"
            onClick={() => setView("documents")}
          >
            <span className="signal-dot amber" />
            <strong>
              {pending.length}{" "}
              {pending.length === 1 ? "document needs" : "documents need"}{" "}
              review
            </strong>
            <span className="muted">
              {running
                ? `${running} processing in the background`
                : "Verify extracted terms before they reach the audit engine"}
            </span>
            <span>Review documents →</span>
          </button>
        )}
        {view === "findings" ? (
          <>
            <section className="hero-summary">
              <div className="hero-balances">
                <div>
                  <div className="metric-label">
                    Active flagged exposure{" "}
                    <span
                      title={data?.exposurePolicy}
                      aria-label="Conservative estimate"
                    >
                      ⓘ
                    </span>
                  </div>
                  <div className="hero-value numeric">
                    {data ? (
                      <AnimatedMoney
                        value={data.kpis.flaggedExposureCents}
                        currency={currency}
                      />
                    ) : (
                      "—"
                    )}
                  </div>
                  <p className="muted fine">
                    Conservative estimate ·{" "}
                    {data?.kpis.flaggedInvoiceCount ?? 0} flagged invoices
                  </p>
                </div>
                <div className="recovered-metric">
                  <div className="metric-label">Confirmed recovered</div>
                  <div className="recovered-value numeric text-green">
                    {data ? (
                      <AnimatedMoney
                        value={data.kpis.recoveredCents}
                        currency={currency}
                      />
                    ) : (
                      "—"
                    )}
                  </div>
                  <p className="muted fine">Logged credits and refunds</p>
                </div>
                <div className="audited-metric">
                  <div className="metric-label">Spend covered by audit</div>
                  <strong className="numeric">
                    {data ? money(data.kpis.totalSpendCents, currency) : "—"}
                  </strong>
                  <p className="muted fine">
                    {currency} only · currencies are never combined
                  </p>
                </div>
              </div>
              <Trend points={data?.trend ?? []} currency={currency} />
            </section>
            <section className="watchlist" aria-label="Vendor watchlist">
              <button
                className={`watch-pill ${vendor === "all" ? "selected" : ""}`}
                onClick={() => setVendor("all")}
              >
                <span>All vendors</span>
                <strong className="numeric">
                  {money(data?.kpis.flaggedExposureCents ?? 0, currency)}
                </strong>
                <small>Active exposure</small>
              </button>
              {data?.vendors.map((v) => (
                <button
                  className={`watch-pill ${vendor === v.id ? "selected" : ""}`}
                  key={v.id}
                  onClick={() => setVendor(vendor === v.id ? "all" : v.id)}
                >
                  <span>
                    <i className="vendor-avatar">{v.name.slice(0, 1)}</i>
                    {v.name}
                  </span>
                  <strong
                    className={`numeric ${v.exposureCents ? "text-coral" : ""}`}
                  >
                    {money(v.exposureCents, currency)}
                  </strong>
                  <small>
                    {v.findingCount} open{" "}
                    {v.findingCount === 1 ? "finding" : "findings"}
                  </small>
                </button>
              ))}
            </section>
            <section className="findings-section">
              <div className="section-heading">
                <div>
                  <h2>
                    Audit findings{" "}
                    <span className="count">{visible.length}</span>
                  </h2>
                  <p className="muted fine">
                    Evidence first. Every amount traces back to a rule and
                    source.
                  </p>
                </div>
                <span className="keyboard-hint">
                  <kbd>j</kbd>
                  <kbd>k</kbd> navigate · <kbd>e</kbd> edit draft
                </span>
              </div>
              <div className="filter-bar">
                <label className="sr-only" htmlFor="rule">
                  Rule type
                </label>
                <select
                  id="rule"
                  value={rule}
                  onChange={(e) => setRule(e.target.value)}
                >
                  <option value="all">All rules</option>
                  {[
                    ...new Set((data?.findings ?? []).map((f) => f.ruleType)),
                  ].map((r) => (
                    <option key={r} value={r}>
                      {label(r)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Severity"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value)}
                >
                  <option value="all">All severities</option>
                  {["HIGH", "MEDIUM", "LOW"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <select
                  aria-label="Finding status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="active">Active findings</option>
                  <option value="all">All history</option>
                  {[
                    "FLAGGED",
                    "UNDER_REVIEW",
                    "DISPUTE_SENT",
                    "RECOVERED",
                    "DISMISSED",
                  ].map((s) => (
                    <option key={s} value={s}>
                      {label(s)}
                    </option>
                  ))}
                  <option value="superseded">Superseded</option>
                </select>
                <select
                  aria-label="Billing month"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                >
                  <option value="all">All billing months</option>
                  {[
                    ...new Set(
                      (data?.invoices ?? []).map((i) => i.billingPeriod),
                    ),
                  ]
                    .sort()
                    .reverse()
                    .map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                </select>
                <button
                  className="text-button"
                  onClick={() => {
                    setVendor("all");
                    setRule("all");
                    setSeverity("all");
                    setStatus("active");
                    setMonth("all");
                  }}
                >
                  Reset filters
                </button>
              </div>
              <div className="table-scroll">
                <table className="findings-table">
                  <thead>
                    <tr>
                      <th>Vendor / invoice</th>
                      <th>Finding</th>
                      <th>Status</th>
                      <th className="number">Billed</th>
                      <th className="number">Expected</th>
                      <th className="number">
                        <button onClick={() => setAscending(!ascending)}>
                          Variance {ascending ? "↑" : "↓"}
                        </button>
                      </th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((f) => (
                      <tr
                        key={f.id}
                        className={f.supersededAt ? "superseded" : ""}
                        onClick={() => select(f.id)}
                      >
                        <td>
                          <div className="vendor-cell">
                            <span className="vendor-avatar">
                              {f.invoice.vendor.name[0]}
                            </span>
                            <span>
                              <strong>{f.invoice.vendor.name}</strong>
                              <small className="numeric muted">
                                {f.invoice.invoiceNumber} ·{" "}
                                {f.invoice.billingPeriod}
                              </small>
                            </span>
                          </div>
                        </td>
                        <td>
                          <strong className="rule-label">
                            {label(f.ruleType)}
                          </strong>
                          <span className="severity">
                            <span
                              className={`severity-dot ${f.severity.toLowerCase()}`}
                            />
                            {label(f.severity)}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`badge ${f.supersededAt ? "neutral" : f.status === "RECOVERED" ? "green" : f.status === "UNDER_REVIEW" ? "amber" : "neutral"}`}
                          >
                            {f.supersededAt ? "Superseded" : label(f.status)}
                          </span>
                          {f.evidenceStale && (
                            <small className="text-amber">
                              Draft needs review
                            </small>
                          )}
                        </td>
                        <td className="number numeric">
                          {f.billedCents === null
                            ? "—"
                            : money(f.billedCents, currency)}
                        </td>
                        <td className="number numeric muted">
                          {f.expectedCents === null
                            ? "—"
                            : money(f.expectedCents, currency)}
                        </td>
                        <td className="number numeric text-coral">
                          <strong>{money(f.overchargeCents, currency)}</strong>
                        </td>
                        <td>
                          <button
                            className="icon-button"
                            aria-label={`Inspect ${f.invoice.invoiceNumber} ${label(f.ruleType)}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              select(f.id);
                            }}
                          >
                            ↗
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!visible.length && (
                <div className="empty-state">
                  <span className="empty-icon">✓</span>
                  <h3>
                    {!data
                      ? "Loading your workspace…"
                      : data.findings.length
                        ? "No findings match these filters."
                        : "Your next audit starts here."}
                  </h3>
                  <p className="muted">
                    Upload a vendor agreement and invoices, or load the
                    benchmark to explore the workspace.
                  </p>
                  <button
                    className="button primary"
                    onClick={() => setUpload(true)}
                  >
                    Add documents
                  </button>
                </div>
              )}
              <p className="fine muted table-note">
                {data?.exposurePolicy} Rule signals are review candidates, not
                confirmed recoveries.
              </p>
            </section>
            {(data?.invoices ?? []).some((i) => i.auditWarning) && (
              <section className="warnings-section">
                <h3>Coverage needs attention</h3>
                {data?.invoices
                  .filter((i) => i.auditWarning)
                  .map((i) => (
                    <p className="notice amber" key={i.id}>
                      <strong>{i.invoiceNumber}</strong> · {i.auditWarning}
                    </p>
                  ))}
              </section>
            )}
          </>
        ) : (
          <section className="documents-section">
            <div className="section-heading">
              <h2>
                Document inbox <span className="count">{documents.length}</span>
              </h2>
              <span className="muted fine">
                Identical file hashes are imported once per vendor and document
                type
              </span>
            </div>
            {!documents.length ? (
              <div className="empty-state">
                <h3>Build your evidence library.</h3>
                <p className="muted">
                  Every uploaded original stays available alongside its reviewed
                  extraction.
                </p>
                <button
                  className="button primary"
                  onClick={() => setUpload(true)}
                >
                  Upload your first document
                </button>
              </div>
            ) : (
              documents.map((doc) => {
                const job = doc.jobs[0];
                return (
                  <article className="document-row" key={doc.id}>
                    <div className="document-icon">
                      {doc.mediaType === "application/pdf"
                        ? "PDF"
                        : doc.mediaType === "text/csv"
                          ? "CSV"
                          : "TXT"}
                    </div>
                    <div className="document-info">
                      <strong>{doc.originalName}</strong>
                      <p className="fine muted">
                        {doc.vendor.name} · {label(doc.kind)} · {doc.currency} ·{" "}
                        {(doc.byteSize / 1024).toFixed(1)} KB ·{" "}
                        {doc.provider === "mock"
                          ? "Mock extraction"
                          : doc.provider}
                      </p>
                      <p className="fine numeric muted">
                        SHA-256 {doc.sha256.slice(0, 16)}…
                      </p>
                      {job && (
                        <div className="job-progress">
                          <progress
                            value={job.progress}
                            max="100"
                            aria-label={`${doc.originalName} processing stage`}
                          />
                          <span className="fine">
                            {job.status === "FAILED"
                              ? "Failed"
                              : label(job.stage)}
                          </span>
                        </div>
                      )}
                      {job?.error && (
                        <p role="alert" className="fine text-coral">
                          {job.error}
                        </p>
                      )}
                    </div>
                    <span
                      className={`badge ${doc.reviewStatus === "NEEDS_REVIEW" ? "amber" : doc.reviewStatus === "APPROVED" ? "green" : "neutral"}`}
                    >
                      {label(doc.reviewStatus)}
                    </span>
                    <div className="inline-fields">
                      <a
                        className="button secondary small"
                        target="_blank"
                        rel="noreferrer"
                        href={`/api/documents/${doc.id}/source`}
                      >
                        Original ↗
                      </a>
                      {doc.reviewStatus === "NEEDS_REVIEW" && (
                        <button
                          className="button primary small"
                          onClick={() => setReview(doc)}
                        >
                          Review extraction
                        </button>
                      )}
                      {job && ["FAILED", "RETRY_WAIT"].includes(job.status) && (
                        <button
                          className="button secondary small"
                          onClick={() => retry(job.id)}
                        >
                          Retry
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </section>
        )}
        <footer className="workspace-footer">
          <span>LedgerGuard · Evidence-backed spend assurance</span>
          <span className="muted">
            Local workspace ·{" "}
            {data?.extractionMode === "mock"
              ? "Sample AI extraction"
              : "Live document extraction"}{" "}
            · Deterministic audit engine
          </span>
        </footer>
      </main>
      {upload && (
        <IngestionDialog
          vendors={vendors}
          close={() => setUpload(false)}
          refresh={refresh}
        />
      )}
      {review && (
        <ReviewDialog
          key={review.id}
          doc={review}
          close={() => setReview(null)}
          refresh={refresh}
        />
      )}
      {settings && (
        <SettingsDialog close={() => setSettings(false)} refresh={refresh} />
      )}
      {selected && (
        <EvidenceInspector
          key={selected.id}
          finding={selected}
          close={() => select(null)}
          refresh={refresh}
          onDirty={setDirty}
        />
      )}
    </div>
  );
}
