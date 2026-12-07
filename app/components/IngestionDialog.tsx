"use client";
import { useRef, useState } from "react";
import { Dialog } from "./Dialog";
import { api, jsonRequest } from "./workspace-types";
type Upload = {
  id: number;
  name: string;
  progress: number;
  status: string;
  error?: string;
};
export function IngestionDialog({
  vendors,
  close,
  refresh,
}: {
  vendors: { id: string; name: string }[];
  close: () => void;
  refresh: () => Promise<unknown>;
}) {
  const [vendor, setVendor] = useState(vendors[0]?.id ?? "");
  const [newName, setNewName] = useState("");
  const [kind, setKind] = useState("INVOICE");
  const [currency, setCurrency] = useState("USD");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const update = (id: number, data: Partial<Upload>) =>
    setUploads((rows) =>
      rows.map((r) => (r.id === id ? { ...r, ...data } : r)),
    );
  async function send(files: File[]) {
    if (busy) return;
    if (!vendor) {
      setError("Add or select a vendor first.");
      return;
    }
    if (!files.length || files.length > 20) {
      setError("Select 1–20 files.");
      return;
    }
    setError("");
    setBusy(true);
    const rows = files.map((f, i) => ({
      id: Date.now() + i,
      name: f.name,
      progress: 0,
      status: "Waiting",
    }));
    setUploads(rows);
    for (const [index, file] of files.entries()) {
      const row = rows[index];
      if (file.size > 10 * 1024 * 1024 || !file.size) {
        update(row.id, {
          error: "Use a nonempty file under 10 MB.",
          status: "Failed",
        });
        continue;
      }
      const form = new FormData();
      form.set("file", file);
      form.set("vendorId", vendor);
      form.set("kind", kind);
      form.set("currency", currency);
      await new Promise<void>((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/documents");
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable)
            update(row.id, {
              progress: Math.round((e.loaded / e.total) * 100),
              status: "Uploading",
            });
        };
        xhr.onload = () => {
          let body;
          try {
            body = JSON.parse(xhr.responseText);
          } catch {
            body = { error: "Upload failed" };
          }
          if (xhr.status >= 200 && xhr.status < 300)
            update(row.id, {
              progress: 100,
              status: body.data[0].duplicate
                ? "Already uploaded"
                : "Queued for extraction",
            });
          else update(row.id, { status: "Failed", error: body.error });
          resolve();
        };
        xhr.onerror = () => {
          update(row.id, {
            status: "Failed",
            error: "Connection interrupted. Select this file again to retry.",
          });
          resolve();
        };
        xhr.send(form);
      });
    }
    setBusy(false);
    await refresh();
  }
  async function addVendor() {
    try {
      const v = await api<{ id: string }>(
        "/api/vendors",
        jsonRequest({ name: newName }),
      );
      setVendor(v.id);
      setNewName("");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Dialog
      title="Add documents"
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="dialog-body stack">
        <p className="muted">
          Upload once. Verify the extraction. Let the audit run in the
          background.
        </p>
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        <label>
          Vendor
          <select value={vendor} onChange={(e) => setVendor(e.target.value)}>
            <option value="">Select vendor</option>
            {vendors.map((v) => (
              <option value={v.id} key={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <div className="inline-fields">
          <input
            aria-label="New vendor name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Or add a new vendor"
          />
          <button
            className="button secondary"
            disabled={!newName.trim() || busy}
            onClick={addVendor}
          >
            Add vendor
          </button>
        </div>
        <div className="two-columns">
          <label>
            Document type
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="INVOICE">Invoices · CSV / PDF</option>
              <option value="CONTRACT">Contracts · TXT / PDF</option>
            </select>
          </label>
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
        </div>
        <button
          className="dropzone"
          disabled={busy}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void send(Array.from(e.dataTransfer.files));
          }}
          onClick={() => input.current?.click()}
        >
          <span className="upload-glyph">↑</span>
          <strong>Drop your files here</strong>
          <span className="muted">
            or browse files · 10 MB each · up to 20 files
          </span>
        </button>
        <input
          ref={input}
          type="file"
          className="sr-only"
          accept={kind === "CONTRACT" ? ".pdf,.txt" : ".pdf,.csv"}
          multiple
          onChange={(e) => {
            void send(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <div aria-live="polite">
          {uploads.map((u) => (
            <div className="upload-row" key={u.id}>
              <div>
                <strong>{u.name}</strong>
                <span className="muted">{u.error ?? u.status}</span>
              </div>
              <progress
                max="100"
                value={u.progress}
                aria-label={`${u.name} upload progress`}
              />
            </div>
          ))}
        </div>
        <p className="fine muted">
          Financial values require approval before auditing. Identical uploads
          reuse the existing document. For a demo, use the{" "}
          <a href="/demo/contract.txt" download>
            sample contract
          </a>{" "}
          and{" "}
          <a href="/demo/invoice.csv" download>
            sample invoice
          </a>{" "}
          with an AcmeCloud vendor.
        </p>
        <button className="button primary" disabled={busy} onClick={close}>
          {busy ? "Uploading…" : "Done — view document progress"}
        </button>
      </div>
    </Dialog>
  );
}
