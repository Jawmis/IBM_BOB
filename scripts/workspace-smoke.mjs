import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
const base = process.argv[2] ?? "http://127.0.0.1:3100";
const token = Date.now().toString();
const json = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
async function api(path, options) {
  const r = await fetch(base + path, options);
  const body = await r.json();
  assert.ok(r.ok, `${path}: ${JSON.stringify(body)}`);
  return body.data;
}
async function until(fn, message) {
  for (let i = 0; i < 120; i++) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(message);
}
async function idle() {
  await until(
    async () =>
      !(await api("/api/jobs")).some((j) =>
        ["QUEUED", "RUNNING", "RETRY_WAIT"].includes(j.status),
      ),
    "Worker did not finish",
  );
}
const dashboard = () => api("/api/dashboard");
let vendor = await api(
  "/api/vendors",
  json({ name: `AcmeCloud verification ${token}` }),
);
async function upload(kind, name, text, currency = "USD") {
  const form = new FormData();
  form.set("vendorId", vendor.id);
  form.set("kind", kind);
  form.set("currency", currency);
  form.set("file", new File([text], name));
  const r = await fetch(base + "/api/documents", {
    method: "POST",
    body: form,
  });
  assert.equal(r.status, 202);
  return (await r.json()).data[0];
}
async function review(id, patch = {}) {
  const doc = await until(async () => {
    const d = (await api("/api/documents")).find((d) => d.id === id);
    if (d?.jobs.some((j) => j.status === "FAILED"))
      throw new Error(d.jobs[0].error);
    return d?.reviewStatus === "NEEDS_REVIEW" ? d : null;
  }, "Extraction did not finish");
  const proposed = JSON.parse(doc.proposedDataJson);
  await api(
    `/api/documents/${id}/review`,
    json({
      action: "approve",
      reviewVersion: doc.reviewVersion,
      data: proposed,
      currency: doc.currency,
      effectiveFrom: "2024-01-01",
      ...patch,
    }),
  );
  await idle();
  return proposed;
}
const csv = (number, date = "2024-11-30", sku = "t3.small", unit = 2000) =>
  `invoiceNumber,invoiceDate,billingPeriod,subtotalCents,totalCents,skuOrRole,description,quantity,unitPriceCents,lineTotalCents\n${number},${date},${date.slice(0, 7)},${unit},${unit},${sku},Compute,1,${unit},${unit}`;
const contract = await upload(
  "CONTRACT",
  "agreement.txt",
  `AcmeCloud verification contract ${token}`,
);
const rules = await review(contract.documentId, { effectiveTo: "2025-01-01" });
const invoice = await upload("INVOICE", "invoice.csv", csv(`TEST-${token}`));
await review(invoice.documentId);
let d = await dashboard();
let finding = d.findings.find(
  (f) =>
    f.invoice.documentId === invoice.documentId &&
    f.ruleType === "RATE_CAP_EXCEEDED",
);
assert.ok(finding, "Rate finding missing after reviewed extraction");
assert.equal(finding.overchargeCents, 200);
const source = await fetch(
  base + `/api/documents/${invoice.documentId}/source`,
);
assert.equal(await source.text(), csv(`TEST-${token}`));
const duplicate = await upload("INVOICE", "renamed.csv", csv(`TEST-${token}`));
assert.equal(duplicate.duplicate, true);
assert.equal(duplicate.documentId, invoice.documentId);
const draft = await api(`/api/findings/${finding.id}/dispute`, {
  method: "POST",
});
let saved = await api(`/api/findings/${finding.id}`, {
  ...json({
    rowVersion: draft.rowVersion,
    disputeDraft: "User-authored draft. Preserve me exactly.",
  }),
  method: "PATCH",
});
saved = await api(`/api/findings/${finding.id}`, {
  ...json({ rowVersion: saved.rowVersion, status: "UNDER_REVIEW" }),
  method: "PATCH",
});
const conflict = await fetch(base + `/api/findings/${finding.id}`, {
  ...json({ rowVersion: 0, disputeDraft: "Must not overwrite" }),
  method: "PATCH",
});
assert.equal(conflict.status, 409);
const sibling = await upload(
  "INVOICE",
  "sibling.csv",
  csv(`SIB-${token}`, "2024-11-30", "different-sku", 1000),
);
await review(sibling.documentId);
finding = (await dashboard()).findings.find((f) => f.id === finding.id);
assert.equal(finding.disputeDraft, "User-authored draft. Preserve me exactly.");
assert.equal(finding.status, "UNDER_REVIEW");
assert.equal(finding.supersededAt, null);
const later = await upload("CONTRACT", "later.txt", `Later contract ${token}`);
await review(later.documentId, {
  effectiveFrom: "2025-01-01",
  data: {
    ...rules,
    rateCards: rules.rateCards.map((r) => ({ ...r, maxUnitPriceCents: 100 })),
  },
});
finding = (await dashboard()).findings.find((f) => f.id === finding.id);
assert.equal(
  finding.overchargeCents,
  200,
  "Historical invoice matched a future contract",
);
const uncovered = await upload(
  "INVOICE",
  "old.csv",
  csv(`OLD-${token}`, "2023-11-30"),
);
await review(uncovered.documentId);
assert.ok(
  (await api("/api/invoices")).find(
    (i) => i.documentId === uncovered.documentId,
  ).auditWarning,
);
const euro = await upload("INVOICE", "eur.csv", csv(`EUR-${token}`), "EUR");
await review(euro.documentId);
assert.ok(
  (await api("/api/invoices")).find((i) => i.documentId === euro.documentId)
    .auditWarning,
);
assert.equal(
  (await api("/api/dashboard?currency=EUR")).kpis.flaggedExposureCents,
  0,
);
finding = (await dashboard()).findings.find((f) => f.id === finding.id);
await api(
  `/api/findings/${finding.id}/recoveries`,
  json({
    rowVersion: finding.rowVersion,
    amountCents: 100,
    reference: `credit-${token}-1`,
  }),
);
finding = (await dashboard()).findings.find((f) => f.id === finding.id);
assert.equal(finding.status, "DISPUTE_SENT");
await api(
  `/api/findings/${finding.id}/recoveries`,
  json({
    rowVersion: finding.rowVersion,
    amountCents: 100,
    reference: `credit-${token}-2`,
  }),
);
finding = (await dashboard()).findings.find((f) => f.id === finding.id);
assert.equal(finding.status, "RECOVERED");
const duplicateRecovery = await api(
  `/api/findings/${finding.id}/recoveries`,
  json({
    rowVersion: finding.rowVersion,
    amountCents: 100,
    reference: `credit-${token}-2`,
  }),
);
assert.ok(duplicateRecovery.id);
const correction = await upload(
  "CONTRACT",
  "corrected.txt",
  `Corrected contract ${token}`,
);
await review(correction.documentId, {
  effectiveFrom: "2024-01-01",
  effectiveTo: "2025-01-01",
  data: {
    ...rules,
    rateCards: rules.rateCards.map((r) => ({ ...r, maxUnitPriceCents: 3000 })),
  },
});
finding = (await dashboard()).findings.find((f) => f.id === finding.id);
assert.ok(finding.supersededAt);
assert.equal(finding.status, "RECOVERED");
assert.equal(finding.disputeDraft, "User-authored draft. Preserve me exactly.");
const detail = await api(`/api/findings/${finding.id}`);
assert.ok(detail.finding.observations.length > 1);
assert.ok(detail.finding.draftVersions.length >= 2);
assert.ok(detail.logs.some((l) => l.action === "RECOVERY_RECORDED"));
const pdf = await fetch(base + `/api/findings/${finding.id}/packet?format=pdf`);
assert.ok(pdf.ok);
const bytes = Buffer.from(await pdf.arrayBuffer());
assert.equal(bytes.subarray(0, 4).toString(), "%PDF");
await mkdir("output/pdf", { recursive: true });
await writeFile("output/pdf/workspace-verification.pdf", bytes);
const md = await fetch(base + `/api/findings/${finding.id}/packet?format=md`);
assert.ok(
  (await md.text()).includes("User-authored draft. Preserve me exactly."),
);
const settings = await api("/api/settings");
assert.equal(settings.openaiKey, undefined);
assert.equal(settings.geminiKey, undefined);
assert.equal(
  (await fetch(base + "/api/settings", json({ provider: "openai" }))).status,
  400,
);
assert.equal(
  (
    await fetch(base + "/api/vendors", {
      ...json({ name: "Must reject cross-origin" }),
      headers: {
        "Content-Type": "application/json",
        Origin: "https://untrusted.invalid",
      },
    })
  ).status,
  403,
);
vendor = await api(
  "/api/vendors",
  json({ name: `AcmeCloud tier verification ${token}` }),
);
const tierContract = await upload(
  "CONTRACT",
  "tier.txt",
  `Tier contract ${token}`,
);
await review(tierContract.documentId, { effectiveTo: "2025-01-01" });
const first = await upload(
  "INVOICE",
  "first.csv",
  csv(`TIER-A-${token}`, "2024-11-30", "unique-a", 800000),
);
await review(first.documentId);
const second = await upload(
  "INVOICE",
  "second.csv",
  csv(`TIER-B-${token}`, "2024-11-30", "unique-b", 800000),
);
await review(second.documentId);
let volume = (await dashboard()).findings.find(
  (f) =>
    f.invoice.documentId === first.documentId &&
    f.ruleType === "UNAPPLIED_VOLUME_DISCOUNT",
);
assert.equal(volume.overchargeCents, 40000);
const volumeDraft = await api(`/api/findings/${volume.id}/dispute`, {
  method: "POST",
});
const third = await upload(
  "INVOICE",
  "third.csv",
  csv(`TIER-C-${token}`, "2024-11-30", "unique-c", 1000000),
);
await review(third.documentId);
volume = (await dashboard()).findings.find((f) => f.id === volume.id);
assert.equal(volume.overchargeCents, 80000);
assert.equal(volume.evidenceStale, true);
assert.equal(volume.disputeDraft, volumeDraft.disputeDraft);
console.log(
  "PASS: async ingestion, HITL approval, deduplication, source storage, preserved drafts/status, edit conflicts, historical contracts, currency isolation, recovery idempotency, soft archive, history and PDF/Markdown exports",
);
