# LedgerGuard

A local financial auditing workspace that compares vendor invoices with approved contract terms, retains evidence and dispute history, and tracks confirmed recoveries.

## Present the application

Start Docker Desktop and run:

```bash
docker compose up -d --build
```

Open [localhost:3000](http://localhost:3000). Both `ledgerguard` and `worker` should become healthy in `docker compose ps`.

1. Click **Load demo**. This adds 51 benchmark invoice records and queues audits. Existing cases, drafts, and recoveries are preserved.
2. Select a vendor or filter findings by rule, severity, status, or billing month.
3. Open a finding to inspect its invoice, contract evidence, billed/expected math, and workflow.
4. Prepare a dispute draft. Edits autosave with version checks; conflicts preserve your text and offer explicit resolution choices.
5. Copy formatted text or download a PDF/Markdown evidence packet. Record an externally sent dispute manually.
6. Log a confirmed credit/refund using a unique reference. Partial recoveries remain open; full recovery completes the case.

Use `j` / `k` to navigate findings and `e` to focus the draft editor. The header offers light/dark themes and a persistent AI environment indicator.

## Upload and review

**Add documents** accepts contract PDF/TXT and invoice PDF/CSV files, up to 10 MB each and 20 files per UI batch. The UI uploads files individually; each has its own result and retry path. Requests over 25 MB are rejected when their length is declared. Original files are retained and SHA-256 hashes prevent repeat ingestion within the same vendor/document type.

Uploads return HTTP 202 after storage and queue persistence. The separate worker progresses through extraction and validation. Every uploaded financial document requires human approval before it enters an audit. Confidence is explicitly uncalibrated rather than represented as an invented percentage.

Open **Documents → Review extraction**, compare source text/PDF with the proposed fields, correct them, select currency, and approve. Contract approval requires an effective start date. The optional end date is exclusive. Versions within the same agreement family use the highest approved version covering the invoice's billing date; multiple qualifying agreement families block the invoice with a warning.

For a quick sample, create an AcmeCloud vendor and upload [the sample contract](public/demo/contract.txt), approve its terms with start date `2024-01-01`, then upload and approve [the sample invoice](public/demo/invoice.csv). Dates and all extracted financial fields can be edited before approval.

The default is **Mock AI mode**: contract and PDF extraction uses benchmark sample data; CSV parsing uses actual uploaded values. This is labeled persistently. The environment dialog can configure OpenAI or Gemini keys; keys are encrypted on the local volume and never returned to the browser. The encryption key lives on that same volume, so this does not protect against a compromised host. Environment variables `LLM_PROVIDER`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, and `GEMINI_MODEL` are also supported until local settings override them. Paid provider calls were not exercised during verification.

## Data safety and architecture

- Next.js 16 / React 19 frontend and API; separate Node 22 worker; Prisma 7 and SQLite.
- Source blobs, database, and local encrypted settings share the persistent Docker volume at `/data`.
- SQLite WAL and a 10-second connection timeout support concurrent reads and short writes. Start with one worker.
- Jobs use transactional claims, leases, heartbeats, retry limits and expired-lease recovery. Worker completion is fenced by its lease token.
- Audit input revisions detect approvals that race with a running audit. Monthly siblings are cached within a runner invocation.
- Deterministic fingerprints reconcile findings without deleting user work. Missing findings are soft-archived; observations and draft versions remain accessible.
- Changed evidence marks an existing draft stale. Status changes and human edits are recorded in the audit log.
- Recoveries have unique references and are recorded independently of status. Exposure is a conservative estimate: the largest remaining finding per invoice, capped at the invoice total. It is not the sum of overlapping rule signals.
- The current release supports USD, EUR, and GBP with integer cents. Values are bounded to the Prisma Int range. General ISO currency exponents and BigInt migration remain a separate extension; no FX conversion is performed.

Original documents do not exist for legacy imports or generated benchmark records; the inspector labels this explicitly. Historical findings may reference superseded contract versions. The benchmark's corrected contract text is added as a new immutable demo version rather than rewriting an approved historical agreement.

PDF packets preserve supported Latin text; unsupported font characters produce an explicit error with a Markdown alternative instead of silently replacing text. Markdown preserves the exact stored text.

## Migrations and backup

Container startup initializes a new database or applies the additive v1-to-v2 migration. Before upgrading an existing v1 database, it creates a SQLite backup beside the database. The migration preserves IDs, monetary values, handwritten drafts and resolved state; legacy resolved records become dismissed cases because no confirmed monetary recovery can be inferred. Startup is repeatable.

The reviewed schema lives in `prisma/schema.prisma`; `plans/ledgerguard-v2.schema.prisma` is the broader design proposal, not the active schema. Migrations use `scripts/migrate-db.mjs`, not an automatic `db push` against existing data.

```bash
docker compose logs --tail=50
docker compose stop
docker compose up -d
```

Stopping/recreating containers preserves the named volume. Keep the database, source files, settings, and encryption key together when backing up. Restore only while both services are stopped, using the matching application version. Do not remove the volume if its data is needed.

## Development and verification

Use Node 22 for native SQLite compatibility:

```bash
npm install
npx prisma generate --config prisma7.config.ts
# For an existing v1 database:
npm run db:migrate
# For a fresh local database only:
npx prisma db push --config prisma7.config.ts
npm run dev
# In another terminal:
npm run worker
```

```bash
npm test
npm run build
docker run --rm ledgerguard:local node scripts/verify-migration.mjs
# Isolated verification services, with their own persistent volume:
LEDGERGUARD_PORT=3100 docker compose -p ledgerguard-verification up -d
node scripts/workspace-smoke.mjs http://127.0.0.1:3100
```

The acceptance script adds disposable test vendors/documents, exercises human approval, historical and currency coverage, evidence changes, draft preservation, recovery idempotency and exports. Use the isolated stack rather than a workspace with real financial data. The earlier `scripts/smoke.mjs` entry point forwards to the current acceptance workflow.

## Deployment scope

This is a local single-user MVP, bound to localhost by Compose. API routes share a context/origin-check wrapper with an optional `LOCAL_API_TOKEN` boundary for API clients. Hosted multi-user auth/RBAC, external S3 storage, OCR for scanned PDFs, FX, calibrated confidence, tamper-proof audit retention, and multiple-worker scaling are not enabled. Do not expose it publicly without implementing authentication and workspace authorization.

The lockfile audit reports the Prisma CLI/config/effect advisory chain. The runtime image explicitly removes those build-only packages after generating the client and schema. Do not force-downgrade Prisma to address a build-tool advisory without reviewing compatibility.

See [AGENTS.md](AGENTS.md) for repository conventions.
