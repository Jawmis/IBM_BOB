# LedgerGuard — Contract-to-Invoice Leakage Auditor
## Implementation Plan

**Goal:** Build a hackathon-grade full-stack web application that lets finance/procurement teams upload vendor contracts and invoices, automatically extracts billing rules via LLM, then runs a 100% deterministic engine to flag overcharges with exact clause citations and generate dispute email drafts.

**Approach:** Greenfield Next.js App Router monorepo. No auth, no external databases, no cloud storage. SQLite via Prisma. LLM behind a single adapter with mock fallback. All arithmetic in integer cents, all in `lib/audit-engine/`.

---

## Architecture Overview

```
Upload (PDF/CSV)
      │
      ▼
lib/extractor/          ← LLM-powered, Zod-validated JSON output
      │
      ▼
Prisma/SQLite           ← Contracts, Invoices, LineItems, Findings
      │
      ▼
lib/audit-engine/       ← Pure TS, zero LLM, integer cents only
      │
      ▼
API Routes (app/api/)   ← Next.js App Router route handlers
      │
      ▼
Dashboard UI (app/)     ← KPI bar, findings table, inspector panel
```

---

## Phase 1 — Project Setup & Database Schema

**Status:** `[x] done`

### Intent
Bootstrap the monorepo from scratch: Next.js app with TypeScript, Tailwind, Prisma/SQLite, Zod, and Vitest all wired up and passing a smoke test. No feature code yet — just the foundation everything else builds on.

### Expected Outcomes
- `npm install && npx prisma db push && npm run dev` works on a clean machine.
- `npm test` runs Vitest and reports 0 failing tests (placeholder suite passes).
- Prisma schema compiles and all 5 tables are created in `prisma/dev.db`.
- `AGENTS.md` exists at root with project-specific commands and conventions.

### Todo List
1. Scaffold Next.js app: `npx create-next-app@latest . --typescript --tailwind --app --src-dir=false --import-alias="@/*"`.
2. Install additional dependencies: `npm install prisma @prisma/client zod pdf-parse` and dev deps `npm install -D vitest @vitest/coverage-v8 tsx`.
3. Add Vitest config to `vitest.config.ts` — point to `lib/**/*.test.ts` and `scripts/**/*.test.ts`.
4. Add `"test": "vitest run"` and `"test:watch": "vitest"` to `package.json` scripts.
5. Initialize Prisma: `npx prisma init --datasource-provider sqlite` — sets `DATABASE_URL="file:./dev.db"` in `.env`.
6. Write `prisma/schema.prisma` with all 5 models (see schema below).
7. Run `npx prisma db push` and verify `prisma/dev.db` is created.
8. Create `lib/llm.ts` stub (returns empty string) and `lib/extractor/index.ts` stub (returns empty rules object).
9. Create `AGENTS.md` at project root (see AGENTS.md section below).
10. Create `.bob/rules-agent/AGENTS.md`, `.bob/rules-ask/AGENTS.md`, `.bob/rules-plan/AGENTS.md`.
11. Write a placeholder Vitest test at `lib/audit-engine/audit-engine.test.ts` that asserts `true === true` to confirm the test runner works.

### Prisma Schema

```prisma
model Vendor {
  id           String     @id @default(cuid())
  name         String
  contactEmail String?
  contracts    Contract[]
  invoices     Invoice[]
}

model Contract {
  id                 String         @id @default(cuid())
  vendorId           String
  vendor             Vendor         @relation(fields: [vendorId], references: [id])
  title              String
  effectiveDate      DateTime
  expiryDate         DateTime?
  rawText            String
  extractedRulesJson String?        // JSON string, parsed via Zod at read time
  createdAt          DateTime       @default(now())
  findings           AuditFinding[]
}

model Invoice {
  id            String            @id @default(cuid())
  vendorId      String
  vendor        Vendor            @relation(fields: [vendorId], references: [id])
  invoiceNumber String
  invoiceDate   DateTime
  billingPeriod String            // e.g. "2024-11"
  subtotalCents Int
  totalCents    Int
  status        String            @default("PENDING") // PENDING | AUDITED | CLEAN
  rawSource     String
  lineItems     InvoiceLineItem[]
  findings      AuditFinding[]
}

model InvoiceLineItem {
  id            String         @id @default(cuid())
  invoiceId     String
  invoice       Invoice        @relation(fields: [invoiceId], references: [id])
  skuOrRole     String
  description   String
  quantity      Float
  unitPriceCents Int
  lineTotalCents Int
  findings      AuditFinding[]
}

model AuditFinding {
  id                String           @id @default(cuid())
  invoiceId         String
  invoice           Invoice          @relation(fields: [invoiceId], references: [id])
  lineItemId        String?
  lineItem          InvoiceLineItem? @relation(fields: [lineItemId], references: [id])
  contractId        String
  contract          Contract         @relation(fields: [contractId], references: [id])
  ruleType          String           // RATE_CAP_EXCEEDED | UNAPPLIED_VOLUME_DISCOUNT | DUPLICATE_BILLING | UNAUTHORIZED_FEE | LINE_MATH_MISMATCH
  severity          String           // HIGH | MEDIUM | LOW
  expectedCents     Int?
  billedCents       Int?
  overchargeCents   Int
  citedClauseSection String?
  citedClauseQuote  String?
  explanation       String
  disputeDraft      String?
  resolved          Boolean          @default(false)
  createdAt         DateTime         @default(now())
}
```

### Relevant Context
- Use `@default(cuid())` for all IDs (Prisma built-in, no UUID library needed).
- `extractedRulesJson` is a plain JSON string; Zod parses it at the app layer, not in Prisma.
- `billingPeriod` is a plain string (e.g. `"2024-11"`) to avoid timezone issues with SQLite date handling.
- `quantity` on `InvoiceLineItem` is `Float` because some invoices bill fractional hours; all *money* values are integer cents.

---

## Phase 2 — Deterministic Audit Engine & Benchmark Tests

**Status:** `[x] done`

### Intent
Implement the core value proposition: 5 pure TypeScript audit rule functions that accept structured data and produce `AuditFinding`-shaped results with zero LLM involvement. Validate them against a seeded 50-invoice benchmark that has 10 planted errors, asserting 100% precision and recall.

### Expected Outcomes
- `npm test` passes all 5 rule suites plus the benchmark precision/recall test.
- `scripts/seed-benchmark.ts` runs (`npx tsx scripts/seed-benchmark.ts`) and writes `data/expected_leakage.json`.
- Each rule has boundary-case tests (e.g. 1 cent below threshold = no finding, at threshold = finding).
- No floating-point arithmetic anywhere in `lib/audit-engine/`.

### Shared Types

Create `lib/types.ts` with Zod schemas and inferred TypeScript types used across all layers:

```typescript
// Key schemas (abbreviated — implement in full)
export const RateCardSchema = z.object({
  roleOrSku: z.string(),
  maxUnitPriceCents: z.number().int(),
  unit: z.string(),
  clauseSection: z.string(),
  clauseQuote: z.string(),
})

export const VolumeDiscountSchema = z.object({
  minMonthlySpendCents: z.number().int(),
  discountPercent: z.number(),
  clauseSection: z.string(),
  clauseQuote: z.string(),
})

export const ExtractedRulesSchema = z.object({
  rateCards: z.array(RateCardSchema),
  volumeDiscounts: z.array(VolumeDiscountSchema),
  allowedFees: z.array(z.string()),
  paymentTerms: z.object({
    netDays: z.number().int(),
    lateFeeCapPercent: z.number().optional(),
    clauseSection: z.string(),
  }).optional(),
})

export type ExtractedRules = z.infer<typeof ExtractedRulesSchema>
```

### Audit Engine File Structure

```
lib/audit-engine/
  index.ts              — runAudit(invoice, contract) → AuditFinding[]
  rules/
    rate-cap.ts         — checkRateCap(lineItem, rateCards) → Finding | null
    volume-discount.ts  — checkVolumeDiscount(invoice, vendorMonthlySpend, discounts) → Finding | null
    duplicate.ts        — checkDuplicate(invoice, allVendorInvoices) → Finding[]
    unauthorized-fee.ts — checkUnauthorizedFee(lineItem, allowedFees) → Finding | null
    line-math.ts        — checkLineMath(lineItem, invoice) → Finding[]
  audit-engine.test.ts  — all unit tests
```

### Rule Specifications

**1. `RATE_CAP_EXCEEDED`**
- Input: `InvoiceLineItem`, `rateCards: RateCard[]`
- Logic: Find the matching rate card by `skuOrRole` (case-insensitive). If `lineItem.unitPriceCents > rateCard.maxUnitPriceCents`, emit finding.
- `overchargeCents = (lineItem.unitPriceCents - rateCard.maxUnitPriceCents) * lineItem.quantity` (round to int via `Math.round`).
- Boundary tests: exact match at cap = no finding; 1 cent over = finding.

**2. `UNAPPLIED_VOLUME_DISCOUNT`**
- Input: `Invoice`, `vendorMonthlySpendCents: number`, `volumeDiscounts: VolumeDiscount[]`
- Logic: Sum all invoices for vendor in same `billingPeriod`. Find the highest tier where `vendorMonthlySpendCents >= minMonthlySpendCents`. Calculate expected discounted total vs actual `invoice.totalCents`.
- `overchargeCents = invoice.totalCents - Math.round(invoice.totalCents * (1 - discountPercent / 100))`
- Boundary tests: 1 cent below threshold = no finding; at threshold = finding.

**3. `DUPLICATE_BILLING`**
- Input: `Invoice`, `allInvoicesForVendorInPeriod: Invoice[]`
- Logic: Flag when `invoiceNumber` is repeated, OR when `(billingPeriod + subtotalCents)` appears in more than one invoice for the same vendor.
- Also check within a single invoice: if two `InvoiceLineItem` rows have identical `(skuOrRole, quantity, unitPriceCents)`.
- `overchargeCents` = the full amount of the duplicate.

**4. `UNAUTHORIZED_FEE`**
- Input: `InvoiceLineItem`, `allowedFees: string[]`
- Logic: If line item `description` contains words like "fee", "surcharge", "charge", "penalty" (case-insensitive), check if any `allowedFees` entry is a substring of the description. If none match, emit finding.
- `overchargeCents = lineItem.lineTotalCents`
- `citedClauseSection = "N/A"`, `citedClauseQuote = "No matching approved fee found in contract."`

**5. `LINE_MATH_MISMATCH`**
- Input: `InvoiceLineItem`, `Invoice`
- Two checks:
  a. `Math.round(lineItem.quantity * lineItem.unitPriceCents) !== lineItem.lineTotalCents`
  b. Sum of all `lineTotalCents` for invoice !== `invoice.subtotalCents`
- `overchargeCents = |billed - expected|`
- No clause citation needed; `explanation` describes the arithmetic discrepancy.

### `runAudit` Orchestrator

`lib/audit-engine/index.ts` accepts:
```typescript
runAudit(
  invoice: Invoice & { lineItems: InvoiceLineItem[] },
  contract: Contract,
  allVendorInvoicesInPeriod: (Invoice & { lineItems: InvoiceLineItem[] })[]
): AuditFindingCreateInput[]
```
Runs all 5 checks and returns an array of Prisma-compatible create inputs (without `id` or `createdAt`).

### Benchmark Seed Script (`scripts/seed-benchmark.ts`)

Generate 3 vendor contracts with realistic billing structures:

| Vendor | Type | Key Rules |
|---|---|---|
| AcmeCloud | Cloud Infrastructure | EC2-equiv rate cards per instance type, volume discount tiers at $10k and $25k/mo |
| FreightCo | Logistics/Freight | Per-pallet rate cards, fuel surcharge (allowed fee), oversize surcharge (allowed fee) |
| TechStaff | IT Consulting | Hourly rate cards per seniority tier (Junior/Senior/Principal), 5% discount above $50k/mo |

Generate 50 invoices: 40 clean (must produce 0 findings), 10 with planted errors (2 per rule type):
- Write planted errors to `data/expected_leakage.json` with structure:
  ```json
  {
    "totalOverchargeCents": 123456,
    "findings": [
      { "invoiceNumber": "INV-002", "ruleType": "RATE_CAP_EXCEEDED", "overchargeCents": 5000 },
      ...
    ]
  }
  ```

### Benchmark Vitest Test

Create `scripts/benchmark.test.ts`:
1. Import and run `seedBenchmark()` to populate an in-memory/test SQLite instance.
2. Run `runAudit` on all 50 invoices.
3. Assert:
   - Findings count for planted invoices = exactly 10 (100% recall).
   - No findings on clean 40 invoices (0 false positives).
   - Sum of `overchargeCents` matches `expected_leakage.json`.

### Relevant Context
- Never use `lineItem.quantity * lineItem.unitPriceCents / 100` — always keep values in cents.
- `Math.round` is the only rounding function used (no `Math.floor`, `Math.ceil`).
- All rule functions are pure — they take plain objects and return findings, no DB calls inside.
- The `runAudit` orchestrator handles DB persistence via API routes, not inside the engine.

---

## Phase 3 — AI Extraction Layer & API Routes

**Status:** `[x] done`

### Intent
Build the LLM adapter, contract rule extractor, invoice parser, and all Next.js API route handlers that wire the upload flow to the audit engine and persist results to SQLite.

### Expected Outcomes
- Uploading a contract PDF/TXT returns a Zod-validated `ExtractedRules` object (mock data by default — no API key needed).
- Uploading a CSV invoice returns structured `InvoiceLineItem[]` rows deterministically.
- `POST /api/audit` triggers `runAudit` and persists all `AuditFinding` rows.
- `GET /api/findings` returns findings with nested contract clause quotes.
- `POST /api/demo` loads the benchmark dataset and runs a full audit in < 2s with zero API key.

### LLM Adapter (`lib/llm.ts`)

```typescript
// Mock is the primary/default mode. Each caller supplies its own mockResponse.
export async function callLLM(prompt: string, mockResponse: string): Promise<string>
```

**Mock is the primary mode.** Priority order:
1. **Default (no `.env`, or `LLM_PROVIDER=mock`)** → return `mockResponse` argument immediately — zero network calls, zero config.
2. If `LLM_PROVIDER=openai` → OpenAI SDK, `gpt-4o-mini`, `response_format: { type: "json_object" }`.
3. If `LLM_PROVIDER=gemini` → Google Generative AI SDK, `gemini-1.5-flash`, JSON mode.
4. If `LLM_PROVIDER=watsonx` → `@ibm-cloud/watsonx-ai` SDK, `ibm/granite-13b-chat-v2`, JSON mode.

Each caller passes its own `mockResponse` so mock output is defined close to the extraction logic. Install real SDKs only when needed; wrap `require()` calls so a missing SDK doesn't crash mock mode.

### Contract Extractor (`lib/extractor/contract.ts`)

```typescript
export async function extractContractRules(rawText: string, vendorHint?: string): Promise<ExtractedRules>
```

- Defines a hardcoded `MOCK_RULES_BY_VENDOR` map keyed by vendor hint (acmecloud, freightco, techstaff). Falls back to AcmeCloud mock if no match.
- **Mock mode (default):** returns the matching mock `ExtractedRules` immediately — no network, no parsing.
- **Real LLM mode:** builds a structured prompt, calls `callLLM`, parses with `ExtractedRulesSchema.parse(JSON.parse(...))`. Retries once on Zod failure. Throws `ExtractionError` on second failure.
- The 3 mock rule objects must be **exact mirrors of the benchmark seed data** so the audit engine reliably catches all 10 planted errors.

### Invoice Parser (`lib/extractor/invoice.ts`)

```typescript
export async function parseInvoiceCSV(csvText: string): Promise<ParsedInvoice>
export async function parseInvoicePDF(pdfBuffer: Buffer): Promise<ParsedInvoice>
```

- CSV: Use `csv-parse/sync` (`npm install csv-parse`) — deterministic, no LLM, works in mock mode.
- PDF: Extract text via `pdf-parse`, then call `callLLM` with a hardcoded mock invoice structure as the `mockResponse`. In mock mode, mock is returned directly.
- `ParsedInvoice` Zod schema mirrors the `Invoice` + `InvoiceLineItem` structure (all cents).

### API Routes

| Route | Method | Handler |
|---|---|---|
| `/api/vendors` | GET | List all vendors with contract/invoice counts |
| `/api/contracts` | POST | Upload contract file, extract rules, persist |
| `/api/invoices` | POST | Upload invoice file(s), parse, persist |
| `/api/audit` | POST | Run audit for given invoiceId(s) or all PENDING |
| `/api/findings` | GET | Return all findings, nested lineItem + clauseQuote |
| `/api/findings/[id]/dispute` | POST | Generate dispute email draft via LLM, persist to finding |
| `/api/demo` | POST | Load benchmark seed data and run full audit |
| `/api/stats` | GET | KPI aggregates: totalSpend, totalLeakage, leakageRate, flaggedCount |

All routes use `zod` to validate request bodies. All return `{ data, error }` shaped JSON.

### Dispute Email Generation

`POST /api/findings/[id]/dispute`:
- Fetches the finding with its invoice, line item, and contract clause quote.
- **Mock mode (default):** Constructs the dispute email from a TypeScript template string, substituting real values from the finding record (vendor name, contact email, invoice #, overcharge in dollars, clause section, verbatim quote, math breakdown). No LLM call. Result is professional and demo-ready.
- **Real LLM mode:** calls `callLLM` with a structured prompt. LLM writes prose only — amounts are injected from DB, **LLM must NOT recalculate.**
- Saves draft to `AuditFinding.disputeDraft` and returns it.

### Relevant Context
- File uploads in Next.js App Router use `request.formData()` — no `multer` needed.
- `pdf-parse` requires `import pdfParse from 'pdf-parse'` (default import) and may need `"moduleResolution": "bundler"` in `tsconfig.json`.
- All Prisma client calls must `await` — wrap in try/catch and return `{ error: e.message }` on failure.
- The 3 mock `ExtractedRules` objects in `lib/extractor/contract.ts` must satisfy `ExtractedRulesSchema` — verify in Phase 2 tests.

---

## Phase 4 — Dashboard & Demo Polish

**Status:** `[x] implemented — production build and container API smoke checks pass; visual browser QA unavailable in this environment`

### Intent
Build the full client UI: KPI bar, upload drawer, findings table with vendor/type filters, the side-by-side audit inspector with clause citations, and the dispute email panel. Wire the "Load Demo Dataset" button to `POST /api/demo`.

### Expected Outcomes
- All 5 KPI metrics display correctly after a demo load.
- Findings table is filterable by vendor and rule type, sorted by `overchargeCents` descending.
- Clicking a finding row opens the inspector with: invoice line item on the left, highlighted contract clause on the right, deterministic math breakdown below, and "Generate Dispute Email" button.
- Dispute email panel shows draft with one-click copy and download buttons.
- "Load Demo Dataset" button triggers the full pipeline and updates all UI state within 2 seconds.
- Zero hardcoded data in UI components — all state from API calls.

### Component Structure

```
app/
  layout.tsx              — Root layout with Tailwind, nav bar
  page.tsx                — Main dashboard (server component shell)

  components/
    KPIBar.tsx            — 4-metric summary cards (client component)
    UploadDrawer.tsx       — Slide-in drawer, drag-drop zones, demo button
    FindingsTable.tsx      — Filterable/sortable findings table (client)
    AuditInspector.tsx     — Side-by-side inspector panel (client)
    DisputeEmailPanel.tsx  — Draft display, copy/download (client)
    VendorFilter.tsx       — Dropdown filter component
    RuleTypeFilter.tsx     — Checkbox/tab filter component

  hooks/
    useFindings.ts         — SWR or fetch wrapper for /api/findings
    useStats.ts            — SWR or fetch wrapper for /api/stats
    useDemo.ts             — Mutation hook for POST /api/demo
```

### Key UI Behaviors

**KPI Bar (`KPIBar.tsx`)**
- Metrics: "Total Spend Audited", "Total Leakage Flagged", "Leakage Rate %", "Invoices Flagged".
- Monetary values formatted as USD with `Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })`.
- Leakage rate badge uses conditional color: green < 1%, yellow 1–3%, red > 3%.

**Upload Drawer (`UploadDrawer.tsx`)**
- Two drop zones: "Drop Contract (PDF or TXT)" and "Drop Invoices (CSV or PDF, multiple)".
- Files upload immediately on drop via `fetch POST /api/contracts` or `/api/invoices`.
- After all uploads, automatically `POST /api/audit` for all PENDING invoices.
- "Load 50-Invoice Demo Benchmark" button calls `POST /api/demo` and closes the drawer.
- Show upload progress per file and audit status (spinner → checkmark / error badge).

**Findings Table (`FindingsTable.tsx`)**
- Columns: Vendor, Invoice #, Rule Type (color-coded badge), Billed, Expected, Overcharge, Status.
- Filters: vendor dropdown + rule type multi-select tabs.
- Sort: default by `overchargeCents` descending; click header to sort.
- Clicking any row sets the selected finding in shared state, opening `AuditInspector`.
- Resolved findings show strikethrough and reduced opacity; "Mark Resolved" button in inspector.

**Audit Inspector (`AuditInspector.tsx`)**
- Left panel: Invoice line item details (description, SKU/role, qty, unit price, total, math breakdown).
- Right panel: Contract clause card with section reference and verbatim quote text, highlighted in yellow.
- Below: Deterministic overcharge calculation displayed step-by-step (e.g. "Billed: $125/hr × 10h = $1,250. Contract cap: $110/hr × 10h = $1,100. Overcharge: $150.00").
- "Generate Dispute Email" button — calls `POST /api/findings/[id]/dispute`, shows loading state, then opens `DisputeEmailPanel`.

**Dispute Email Panel (`DisputeEmailPanel.tsx`)**
- Displays draft as editable textarea.
- "Copy to Clipboard" button (navigator.clipboard API).
- "Download as .txt" button (creates a Blob and triggers download).
- Shows vendor contact email pre-filled in a "To:" display field.

### Styling Conventions
- Use Tailwind utility classes only — no CSS modules, no `styled-components`.
- Color palette: slate-900 background, slate-800 cards, indigo-500 for primary actions, red-500 for high severity, yellow-400 for medium, blue-400 for low.
- Use `shadcn/ui` components for `Dialog`, `Badge`, `Button`, `Tabs`, `Table` — install via `npx shadcn@latest init` and `npx shadcn@latest add button badge dialog table tabs`.
- All client components: `'use client'` directive at top of file.

### AGENTS.md Content

Create `AGENTS.md` at project root with:

```markdown
# AGENTS.md

This file provides guidance to agents when working with code in this repository.

## Stack
Next.js 15 App Router + TypeScript + Tailwind CSS + Prisma/SQLite + Zod + Vitest

## Commands
- `npm install && npx prisma db push && npm run dev` — full setup from scratch
- `npm test` — run Vitest (all unit tests + 50-invoice benchmark precision/recall)
- `npm run test:watch` — Vitest in watch mode
- `npx tsx scripts/seed-benchmark.ts` — regenerate benchmark data/expected_leakage.json
- `npx prisma studio` — browse SQLite data at localhost:5555

## Critical Conventions (non-obvious)
- ALL money stored and computed in integer CENTS — never floating-point dollars. Use `Math.round` only for rounding.
- `lib/audit-engine/` rules are pure functions with ZERO LLM calls — do not add async or DB calls inside them.
- `lib/llm.ts` returns empty/mock output when no API key is set — the app must never crash without a key.
- `extractedRulesJson` on `Contract` is a JSON string — always parse through `ExtractedRulesSchema.parse(JSON.parse(...))` before use.
- `billingPeriod` on `Invoice` is a string like `"2024-11"` (not a Date) — SQLite timezone issues.
- `runAudit` returns Prisma create inputs (no id/createdAt) — the API route handles DB persistence, not the engine.
- File uploads use `request.formData()` in App Router — no multer.
- `pdf-parse` requires default import: `import pdfParse from 'pdf-parse'`.

## LLM Provider Config (.env)
- Default: mock mode — **no `.env` file required**, demo works with zero config.
- To enable real LLM: set `LLM_PROVIDER=openai|gemini|watsonx` + corresponding API key.
- `OPENAI_API_KEY`, `GEMINI_API_KEY`, `WATSONX_API_KEY`, `WATSONX_PROJECT_ID`, `WATSONX_URL`
- `.env.example` ships with `# LLM_PROVIDER=openai` (commented out) so mock is always default.

## Test File Location
- Audit engine tests: `lib/audit-engine/audit-engine.test.ts`
- Benchmark test: `scripts/benchmark.test.ts`
- Run single test file: `npx vitest run lib/audit-engine/audit-engine.test.ts`

## shadcn/ui
- Installed via `npx shadcn@latest init` — components live in `components/ui/`
- Add components: `npx shadcn@latest add button badge dialog table tabs`
```

---

## Cross-Cutting Constraints Summary

| Constraint | Where enforced |
|---|---|
| Zero float arithmetic on money | `lib/audit-engine/` — only integers and `Math.round` |
| LLM never calculates amounts | `lib/extractor/` prompt design + `lib/audit-engine/` has no LLM |
| Every finding has clause citation | Zod schema makes `citedClauseSection` required except DUPLICATE + LINE_MATH |
| App works without API key | `lib/llm.ts` mock is PRIMARY mode, real providers are opt-in |
| No auth, no RBAC | Confirmed out of scope — no middleware, no session handling |
| No external email sending | Dispute drafts are text in DB, copyable/downloadable in UI only |
| No Docker, no external DB | SQLite `prisma/dev.db` only |
| `npm install && prisma db push && npm run dev` clean on any machine | All deps in `package.json`, Prisma generates client on `postinstall` |

---

## Open Questions / Decisions Needed

None — all critical decisions are specified in the brief. Defaults applied:

- **shadcn/ui** chosen for component library (consistent with Next.js + Tailwind ecosystem).
- **`csv-parse`** for CSV parsing (battle-tested, sync API, no LLM needed).
- **`swr`** for client-side data fetching (simpler than React Query for this scope — `npm install swr`).
- **`cuid()`** for all IDs (Prisma built-in, no UUID package).
- **Dispute email generation**: LLM used for prose only; all amounts injected from DB finding record.
