# LedgerGuard

LedgerGuard checks vendor invoices against contract billing rules, flags potential overcharges, and prepares dispute email drafts.

## Present with Docker (recommended)

Start Docker Desktop, then run:

```bash
docker compose up -d --build
```

Open [http://localhost:3000](http://localhost:3000). Click **Load demo data** and confirm the reset. This loads 51 invoice records (including a deliberate duplicate), audits them, and refreshes the KPIs. Select a finding to inspect its evidence, generate a dispute draft, copy or download it, and mark it resolved. Use the vendor and rule filters to narrow the findings.

SQLite data persists in the `ledgerguard-data` Docker volume across restarts. `docker compose stop` stops the app without deleting the data; `docker compose up -d` starts it again. Check readiness with `docker compose ps` and logs with `docker compose logs --tail=50`.

The container runs as a non-root user on Node 22 and binds only to localhost. This MVP has no authentication and is intended for a local presentation. Demo loading replaces all records in that app's database after confirmation. The Docker database is separate from `prisma/dev.db`.

## Run locally with Node 22

```bash
npm install
npx prisma db push --config prisma7.config.ts
npx prisma generate --config prisma7.config.ts
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Use **Load demo data** to seed and audit the included benchmark, or add a vendor and upload a contract (PDF/TXT) followed by invoices (CSV/PDF).

The application runs in mock LLM mode by default and does not require an API key. Contract/PDF extraction in this mode uses benchmark sample data, clearly labeled in the UI; CSV parsing and audit arithmetic use the uploaded values. Set `LLM_PROVIDER=openai` and `OPENAI_API_KEY` to enable real extraction. Gemini is also supported through `LLM_PROVIDER=gemini`, `GEMINI_API_KEY`, and optional `GEMINI_MODEL`. For Docker, set these variables in the service's `environment` section in `compose.yaml`, then recreate the container. All audit calculations are deterministic and money is stored in integer cents. Live providers require network access and have not been exercised with paid API keys.

To upload a sample, add/select an AcmeCloud vendor, upload [the sample contract](public/demo/contract.txt), then [the sample invoice](public/demo/invoice.csv). The CSV amount exceeds the demo contract rate cap and should produce a finding. Files must be nonempty and at most 10 MB each; invoice batches are limited to 20 files. Upload batches are atomic, and affected monthly siblings are re-audited. Re-auditing replaces findings, including their resolution state and drafts.

## Checks

```bash
npm test
npm run build
# Against a disposable demo container database only; this resets its data:
node scripts/smoke.mjs http://127.0.0.1:3000
```

See [AGENTS.md](./AGENTS.md) for repository conventions and additional commands.

If local SQLite reports a Node ABI mismatch, switch to Node 22 and reinstall dependencies under that runtime, or use Docker. Production builds use Webpack to avoid the Turbopack worker port failure in restricted environments.

Dependency audit currently reports three high-severity entries along the Prisma CLI → @prisma/config → effect chain (GHSA-7589-6fvf-x4pw). These build-tool packages are excluded from the standalone runtime container; the audit still includes them through Prisma's peer dependency graph. No forced Prisma downgrade was applied. Recheck this advisory before using the project beyond the local MVP.
