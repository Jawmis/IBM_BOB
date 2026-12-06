# Project Architecture Rules (Non-Obvious Only)

- The audit engine (`lib/audit-engine/`) is a pure function layer — no Prisma, no HTTP, no LLM; keep it that way
- The extraction layer (`lib/extractor/`) is the ONLY place LLM calls happen — audit engine never calls LLM
- `runAudit` is called **per-invoice** with `allVendorInvoicesInPeriod` as context — not in batch; volume discount and duplicate checks need sibling invoices
- `lib/audit-runner.ts` is the bridge between the pure engine and the DB — it deletes old findings then creates new ones (replace, not append)
- `DUPLICATE_BILLING` cross-invoice check uses sorted line-item content signatures — a matching subtotal alone is NOT sufficient to trigger it
- Benchmark precision/recall is the acceptance gate — 10/10 planted findings, 0 false positives; any change to audit rules must maintain this
- `data/expected_leakage.json` is the ground truth for the benchmark test — regenerate with `npm run seed` after changing seed data
- Mock `ExtractedRules` are imported directly from `scripts/seed-benchmark.ts` into `lib/extractor/contract.ts` — sync is automatic, do not copy them
- Dispute email generation in mock mode uses a TypeScript template string, not LLM — intentional for reliability
- SQLite concurrency is not a concern (single-user, no parallel writes) — no connection pooling needed
- `PrismaBetterSqlite3` v7 takes `{ url }` config (not a `Database` instance) — the two DB path locations (`lib/prisma.ts` and `prisma7.config.ts`) must stay in sync
