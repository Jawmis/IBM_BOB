"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Vendor = { id: string; name: string; contactEmail?: string | null };
type Finding = {
  id: string;
  ruleType: string;
  severity: string;
  expectedCents: number | null;
  billedCents: number | null;
  overchargeCents: number;
  citedClauseSection: string | null;
  citedClauseQuote: string | null;
  explanation: string;
  disputeDraft: string | null;
  resolved: boolean;
  invoice: { invoiceNumber: string; billingPeriod: string; vendor: Vendor };
  lineItem?: {
    description: string;
    skuOrRole: string;
    quantity: number;
    unitPriceCents: number;
    lineTotalCents: number;
  } | null;
};
type Dashboard = {
  extractionMode: string;
  kpis: {
    totalSpendCents: number;
    totalLeakageCents: number;
    leakageRatePercent: number;
    flaggedInvoiceCount: number;
  };
  findings: Finding[];
};

const money = (cents: number | null | undefined) =>
  cents == null
    ? "—"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
      }).format(cents / 100);
const ruleName = (key: string) =>
  key
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

export default function Home() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [selected, setSelected] = useState<Finding | null>(null);
  const [vendorFilter, setVendorFilter] = useState("all");
  const [ruleFilter, setRuleFilter] = useState("all");
  const [ascending, setAscending] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [newVendor, setNewVendor] = useState("");
  const [draft, setDraft] = useState("");
  const actionLock = useRef(false);

  const refresh = useCallback(async () => {
    const [d, v] = await Promise.all([
      fetch("/api/dashboard"),
      fetch("/api/vendors"),
    ]);
    const dj = await d.json();
    const vj = await v.json();
    if (!d.ok) throw new Error(dj.error ?? "Could not load dashboard");
    if (!v.ok) throw new Error(vj.error ?? "Could not load vendors");
    setDashboard(dj.data);
    setSelected((current) =>
      current
        ? (dj.data.findings.find((f: Finding) => f.id === current.id) ?? null)
        : null,
    );
    setVendors(vj.data ?? []);
  }, []);

  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, [refresh]);

  const visibleFindings = useMemo(
    () =>
      (dashboard?.findings ?? []).filter(
        (f) =>
          (vendorFilter === "all" || f.invoice.vendor.id === vendorFilter) &&
          (ruleFilter === "all" || f.ruleType === ruleFilter),
      ).sort((a, b) => ascending ? a.overchargeCents - b.overchargeCents : b.overchargeCents - a.overchargeCents),
    [dashboard, vendorFilter, ruleFilter, ascending],
  );

  async function runAction(label: string, action: () => Promise<void>) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(label);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy("");
      actionLock.current = false;
    }
  }

  async function loadDemo() {
    if (
      !window.confirm(
        "Load 50 demo invoices? This replaces all current vendors, contracts, invoices, and findings.",
      )
    )
      return;
    await runAction("demo", async () => {
      const response = await fetch("/api/demo/seed", { method: "POST" });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Demo load failed");
      await refresh();
      setSelected(null);
      setDraft("");
      setVendorId("");
      setVendorFilter("all");
      setRuleFilter("all");
      setNotice(
        `Loaded ${json.data.invoicesLoaded} invoices and found ${json.data.findingsCreated} billing issues.`,
      );
    });
  }

  async function createVendor() {
    await runAction("vendor", async () => {
      const response = await fetch("/api/vendors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newVendor }),
      });
      const json = await response.json();
      if (!response.ok)
        throw new Error(json.error ?? "Could not create vendor");
      setNewVendor("");
      await refresh();
      setVendorId(json.data.id);
      setNotice("Vendor added.");
    });
  }

  async function upload(
    fileList: FileList | null,
    kind: "contract" | "invoice",
  ) {
    if (!fileList?.length) return;
    await runAction(kind, async () => {
      if (!vendorId) throw new Error("Select a vendor before uploading.");
      const form = new FormData();
      form.set("vendorId", vendorId);
      Array.from(fileList).forEach((f) => form.append("file", f));
      const response = await fetch(
        kind === "contract" ? "/api/contracts" : "/api/invoices",
        { method: "POST", body: form },
      );
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Upload failed");
      await refresh();
      setNotice(
        kind === "invoice"
          ? `Uploaded ${json.data.created} invoice(s); ${json.data.findingsCreated} finding(s) created.`
          : "Contract uploaded and billing rules extracted.",
      );
    });
  }

  async function generateDraft(finding: Finding) {
    await runAction("draft", async () => {
      const response = await fetch(`/api/findings/${finding.id}/dispute`, {
        method: "POST",
      });
      const json = await response.json();
      if (!response.ok)
        throw new Error(json.error ?? "Draft generation failed");
      setDraft(json.data.disputeDraft);
      await refresh();
    });
  }

  async function toggleResolved(finding: Finding) {
    await runAction("resolve", async () => {
      const response = await fetch(`/api/findings/${finding.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolved: !finding.resolved }),
      });
      const json = await response.json();
      if (!response.ok)
        throw new Error(json.error ?? "Could not update finding");
      await refresh();
      setSelected((current) =>
        current ? { ...current, resolved: json.data.resolved } : current,
      );
      setNotice(
        json.data.resolved ? "Finding marked resolved." : "Finding reopened.",
      );
    });
  }

  const k = dashboard?.kpis;
  return (
    <main className="min-h-screen bg-[#f5f7fb] text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between px-6 py-4">
          <a className="flex items-center gap-3" href="#top">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-lg font-black text-white">
              L
            </span>
            <span>
              <b className="block text-lg tracking-tight">LedgerGuard</b>
              <small className="text-slate-500">Contract intelligence</small>
            </span>
          </a>
          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex">
            <a href="#overview" className="hover:text-indigo-700">
              Overview
            </a>
            <a href="#findings" className="hover:text-indigo-700">
              Findings
            </a>
            <a href="#uploads" className="hover:text-indigo-700">
              Documents
            </a>
          </nav>
          <button
            onClick={loadDemo}
            disabled={!!busy}
            className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
          >
            {busy === "demo" ? "Loading demo…" : "Load demo data"}
          </button>
        </div>
      </header>

      <div id="top" className="mx-auto max-w-[1440px] px-6 py-8">
        <section
          id="overview"
          className="mb-8 flex flex-wrap items-end justify-between gap-4"
        >
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-[.18em] text-indigo-600">
              Spend assurance / overview
            </p>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Find the money hiding in your invoices.
            </h1>
            <p className="mt-2 text-slate-500">
              Contract terms checked against every billed line, with evidence
              ready to act on.
            </p>
          </div>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
            ● Audit engine ready
          </span>
        </section>

        {error && (
          <div
            role="alert"
            className="mb-5 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
            <button onClick={() => setError("")} aria-label="Dismiss error">
              ×
            </button>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            {notice}
          </div>
        )}
      {dashboard?.extractionMode === 'mock' && <p className="mb-5 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Demo extraction mode: contract and PDF uploads use sample rules/data. CSV invoices are parsed from your file. Configure an AI provider for real document extraction.</p>}
        {error && (
          <button
            className="mb-4 text-sm font-semibold text-indigo-700"
            onClick={() => runAction("refresh", refresh)}
          >
            Retry loading data
          </button>
        )}

        <section className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            [
              "Total spend audited",
              money(k?.totalSpendCents),
              "Across all processed invoices",
              "◫",
            ],
            [
              "Leakage identified",
              money(k?.totalLeakageCents),
              "Potential recoverable spend",
              "↗",
            ],
            [
              "Leakage rate",
              k ? `${k.leakageRatePercent}%` : "—",
              "Of total audited spend",
              "%",
            ],
            [
              "Invoices flagged",
              k?.flaggedInvoiceCount ?? "—",
              "Invoices with findings",
              "⚑",
            ],
          ].map(([label, value, sub, icon], i) => (
            <article
              key={label}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-500">{label}</p>
                <span
                  className={`grid h-9 w-9 place-items-center rounded-xl ${i === 1 ? "bg-rose-50 text-rose-600" : "bg-indigo-50 text-indigo-600"}`}
                >
                  {icon}
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold tracking-tight">{value}</p>
              <p className="mt-1 text-xs text-slate-500">{sub}</p>
            </article>
          ))}
        </section>

        <section
          id="findings"
          className="mb-8 grid gap-6 xl:grid-cols-[minmax(0,1fr)_390px]"
        >
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="font-bold">Audit findings</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Prioritized by potential recovery amount
                </p>
              </div>
              <div className="flex gap-2">
                <select
                  aria-label="Filter by vendor"
                  value={vendorFilter}
                  onChange={(e) => setVendorFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <option value="all">All vendors</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by rule"
                  value={ruleFilter}
                  onChange={(e) => setRuleFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <option value="all">All rules</option>
                  {Array.from(
                    new Set((dashboard?.findings ?? []).map((f) => f.ruleType)),
                  ).map((r) => (
                    <option key={r} value={r}>
                      {ruleName(r)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {!dashboard ? (
              <div className="p-12 text-center text-sm text-slate-500">
                {error ? 'Dashboard unavailable. Use Retry loading data above.' : 'Loading audit results…'}
              </div>
            ) : visibleFindings.length === 0 ? (
              <div className="p-12 text-center">
                <p className="font-semibold">No findings to show</p>
                <p className="mt-1 text-sm text-slate-500">
                  Load the demo dataset or upload invoices to run an audit.
                </p>
                <button
                  onClick={loadDemo}
                  disabled={!!busy}
                  className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
                >
                  Load demo data
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                    <tr>
                      {[
                        "Vendor / invoice",
                        "Finding",
                        "Billed",
                        "Expected",
                        "Potential recovery",
                        "Status",
                      ].map((h) => (
                        <th
                          key={h}
                          className="whitespace-nowrap px-5 py-3 font-semibold"
                        >
                          {h === 'Potential recovery' ? <button onClick={() => setAscending(!ascending)}>Potential recovery {ascending ? '↑' : '↓'}</button> : h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleFindings.map((f) => (
                      <tr
                        key={f.id}
                        tabIndex={0}
                        aria-label={`Inspect ${f.invoice.invoiceNumber}: ${ruleName(f.ruleType)}`}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(f); setDraft(f.disputeDraft ?? ''); } }}
                        onClick={() => {
                          setSelected(f);
                          setDraft(f.disputeDraft ?? "");
                        }}
                        className={`cursor-pointer transition hover:bg-indigo-50/50 ${selected?.id === f.id ? "bg-indigo-50" : ""}`}
                      >
                        <td className="whitespace-nowrap px-5 py-4">
                          <b className="block">{f.invoice.vendor.name}</b>
                          <span className="text-xs text-slate-500">
                            {f.invoice.invoiceNumber} ·{" "}
                            {f.invoice.billingPeriod}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-5 py-4">
                          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                            {ruleName(f.ruleType)}
                          </span>
                        </td>
                        <td className="px-5 py-4">{money(f.billedCents)}</td>
                        <td className="px-5 py-4">{money(f.expectedCents)}</td>
                        <td className="whitespace-nowrap px-5 py-4 font-bold text-rose-600">
                          {money(f.overchargeCents)}
                        </td>
                        <td className="px-5 py-4 text-xs">{f.resolved ? 'Resolved' : 'Open'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <aside className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            {selected ? (
              <>
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-widest text-indigo-600">
                      Finding details
                    </p>
                    <h2 className="mt-2 text-xl font-bold">
                      {ruleName(selected.ruleType)}
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      {selected.invoice.vendor.name} ·{" "}
                      {selected.invoice.invoiceNumber}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setSelected(null);
                      setDraft("");
                    }}
                    className="text-xl text-slate-400"
                    aria-label="Close finding"
                  >
                    ×
                  </button>
                </div>
                <div className="mt-5 rounded-xl bg-rose-50 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-rose-700">
                    Potential recovery
                  </p>
                  <p className="mt-1 text-2xl font-bold text-rose-700">
                    {money(selected.overchargeCents)}
                  </p>
                </div>
                <p className="mt-4 text-sm leading-6 text-slate-600">
                  {selected.explanation}
                </p>
                <p className="mt-2 text-xs font-semibold text-slate-500">
                  {selected.severity} severity ·{" "}
                  {selected.resolved ? "Resolved" : "Open"} · Billed{" "}
                  {money(selected.billedCents)} / Expected{" "}
                  {money(selected.expectedCents)}
                </p>
                <button
                  onClick={() => toggleResolved(selected)}
                  disabled={!!busy}
                  className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-60"
                >
                  {selected.resolved ? "Reopen finding" : "Mark resolved"}
                </button>
                {selected.lineItem && (
                  <div className="mt-5 border-t border-slate-100 pt-4">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Invoice line
                    </h3>
                    <p className="mt-2 font-semibold">
                      {selected.lineItem.description}
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      {selected.lineItem.skuOrRole} ·{" "}
                      {selected.lineItem.quantity} ×{" "}
                      {money(selected.lineItem.unitPriceCents)} ={" "}
                      {money(selected.lineItem.lineTotalCents)}
                    </p>
                  </div>
                )}
                <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-amber-900">
                    Contract evidence
                  </h3>
                  <p className="mt-2 text-sm font-semibold text-amber-950">
                    {selected.citedClauseSection ?? "No clause reference"}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-amber-900">
                    {selected.citedClauseQuote ??
                      "Review the explanation and contract terms for supporting evidence."}
                  </p>
                </div>
                <button
                  onClick={() => generateDraft(selected)}
                  disabled={!!busy}
                  className="mt-5 w-full rounded-lg bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {busy === "draft"
                    ? "Preparing draft…"
                    : "Generate dispute email"}
                </button>
                {draft && (
                  <div className="mt-4">
                    <label
                      className="text-xs font-bold uppercase tracking-wide text-slate-500"
                      htmlFor="draft"
                    >
                      Dispute draft
                    </label>
                    <textarea
                      id="draft"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      className="mt-2 min-h-48 w-full rounded-lg border border-slate-200 p-3 text-xs leading-5"
                    />
                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={() =>
                          navigator.clipboard
                            .writeText(draft)
                            .then(() => setNotice("Draft copied to clipboard."))
                            .catch(() =>
                              setError("Clipboard access is unavailable."),
                            )
                        }
                        className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold"
                      >
                        Copy draft
                      </button>
                      <button
                        onClick={() => {
                          const a = document.createElement("a");
                          a.href = URL.createObjectURL(
                            new Blob([draft], { type: "text/plain" }),
                          );
                          a.download = `dispute-${selected.invoice.invoiceNumber}.txt`;
                          a.click();
                          URL.revokeObjectURL(a.href);
                        }}
                        className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold"
                      >
                        Download .txt
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="flex h-full min-h-64 flex-col items-center justify-center text-center">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-indigo-50 text-xl text-indigo-600">
                  ⌕
                </span>
                <h2 className="mt-4 font-bold">Audit inspector</h2>
                <p className="mt-2 max-w-xs text-sm leading-6 text-slate-500">
                  Select a finding to review the invoice evidence, contract
                  clause, and draft a dispute.
                </p>
              </div>
            )}
          </aside>
        </section>

        <section
          id="uploads"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="mb-4">
            <p className="text-xs font-bold uppercase tracking-widest text-indigo-600">
              Bring your own data
            </p>
            <h2 className="mt-1 text-xl font-bold">Documents & vendors</h2>
            <p className="mt-1 text-sm text-slate-500">
              Upload a contract first, then invoices for the same vendor.
            </p>
            <p className="mt-2 text-xs text-indigo-700">Try AcmeCloud with the <a className="underline" href="/demo/contract.txt" download>sample contract</a> and <a className="underline" href="/demo/invoice.csv" download>sample CSV invoice</a>. Up to 10 MB per file.</p>
          </div>
          <div className="grid gap-4 lg:grid-cols-[1fr_1fr_1fr]">
            <div className="flex gap-2">
              <input
                value={newVendor}
                onChange={(e) => setNewVendor(e.target.value)}
                placeholder="New vendor name"
                className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
              <button
                disabled={!newVendor.trim() || !!busy}
                onClick={createVendor}
                className="rounded-lg border border-slate-200 px-3 text-sm font-semibold"
              >
                Add
              </button>
            </div>
            <select
              aria-label="Select upload vendor"
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="">Select vendor…</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-2">
              <label className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-50">
                {busy === "contract" ? "Uploading…" : "Upload contract"}
                <input
                  className="hidden"
                  type="file"
                  accept=".pdf,.txt,text/plain,application/pdf"
                  disabled={!!busy}
                  onChange={(e) => {
                    upload(e.target.files, "contract");
                    e.currentTarget.value = "";
                  }}
                />
              </label>
              <label className="cursor-pointer rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                {busy === "invoice" ? "Auditing…" : "Upload invoices"}
                <input
                  className="hidden"
                  type="file"
                  accept=".pdf,.csv,application/pdf,text/csv"
                  multiple
                  disabled={!!busy}
                  onChange={(e) => {
                    upload(e.target.files, "invoice");
                    e.currentTarget.value = "";
                  }}
                />
              </label>
            </div>
          </div>
        </section>
        <footer className="py-8 text-center text-xs text-slate-400">
          LedgerGuard · Deterministic contract-to-invoice auditing
        </footer>
      </div>
    </main>
  );
}
