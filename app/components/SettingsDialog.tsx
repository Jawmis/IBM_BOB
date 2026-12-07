"use client";
import { useEffect, useState } from "react";
import { Dialog } from "./Dialog";
import { api, jsonRequest } from "./workspace-types";
export function SettingsDialog({
  close,
  refresh,
}: {
  close: () => void;
  refresh: () => Promise<unknown>;
}) {
  const [provider, setProvider] = useState("mock");
  const [key, setKey] = useState("");
  const [configured, setConfigured] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{
      provider: string;
      openaiConfigured: boolean;
      geminiConfigured: boolean;
    }>("/api/settings")
      .then((s) => {
        setProvider(s.provider);
        setConfigured(
          [
            s.openaiConfigured ? "OpenAI configured" : "",
            s.geminiConfigured ? "Gemini configured" : "",
          ]
            .filter(Boolean)
            .join(" · "),
        );
      })
      .catch((e) => setError(e.message));
  }, []);
  async function save() {
    setBusy(true);
    try {
      await api(
        "/api/settings",
        jsonRequest({ provider, apiKey: key || undefined }),
      );
      setKey("");
      await refresh();
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="AI environment" close={close}>
      <div className="dialog-body stack">
        <p className="muted">
          Choose how documents are interpreted. The audit engine always uses
          deterministic rules.
        </p>
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        <label>
          Provider
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
          >
            <option value="mock">Mock · sample extraction</option>
            <option value="openai">Live · OpenAI</option>
            <option value="gemini">Live · Gemini</option>
          </select>
        </label>
        {provider !== "mock" && (
          <label>
            API key
            <input
              autoComplete="off"
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="Leave blank to keep the configured key"
            />
          </label>
        )}
        <p className="fine muted">
          {configured || "No API keys configured."} Keys are encrypted on the
          local volume and never returned to the browser. The encryption key is
          on the same local volume; this protects stored values, not a
          compromised host.
        </p>
        <button className="button primary" disabled={busy} onClick={save}>
          {busy ? "Saving…" : "Save environment"}
        </button>
      </div>
    </Dialog>
  );
}
