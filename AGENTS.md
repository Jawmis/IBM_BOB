# AGENTS.md

This file provides guidance to agents when working with code in this repository.

## Commands
- `npx vitest run lib/audit-engine/audit-engine.test.ts` — run a single test file
- `npm run seed` — regenerate `data/expected_leakage.json` (ground truth for benchmark test)
- `npx prisma db push` — apply schema changes to `prisma/dev.db`
- `npx prisma generate` — regenerate client after schema changes (output: `app/generated/prisma/`)

## Critical Conventions

**Prisma 7 (breaking changes from v5/v6)**
- Config is `prisma7.config.ts` (not `prisma.config.ts`) — datasource URL lives there, NOT in `prisma/schema.prisma`
- Import DB client from `lib/prisma.ts` only — never `new PrismaClient()` directly
- `PrismaBetterSqlite3` (camelCase) takes `{ url: "/abs/path/to/dev.db" }` — NOT a `Database` instance
- Generated types: `@/app/generated/prisma/client` — auto-generated, do not hand-edit
- The `{ adapter } as any` cast in `lib/prisma.ts` is intentional — Prisma 7 types not fully reconciled

**ESM (`"type": "module"` in `package.json`)**
- `__dirname` unavailable — use `import.meta.dirname`; no `require()` anywhere
- `@google/generative-ai` is NOT installed — Gemini uses `import('...' as any)` to suppress TS error; do not add type annotations for it

**Next.js 16 App Router**
- Dynamic route params are `Promise<{...}>` — always `await context.params` before destructuring
- All API routes return `{ data }` on success, `{ error }` on failure (defined locally in each route file)
- File uploads: `request.formData()` — no multer; `form.getAll('file')` for multi-file

**Money arithmetic**
- ALL values in integer **cents** — never floating-point dollars; `Math.round` only; format to dollars in UI layer only

**Audit engine (`lib/audit-engine/`)**
- All 5 rule functions are pure sync — zero async, zero Prisma, zero LLM
- `runAudit` returns `AuditFindingInput[]` (no `id`/`createdAt`) — `lib/audit-runner.ts` handles DB persistence
- `runAndPersistAudit` reconciles stable finding fingerprints; never delete findings or reset drafts/status during re-audits. Missing findings are soft-archived with supersededAt.
- `runAudit` called per-invoice with `allVendorInvoicesInPeriod` for context (volume discount + duplicate checks need siblings)
- `DUPLICATE_BILLING` cross-invoice check uses sorted line-item signatures (`skuOrRole:qty:unitPrice`), NOT subtotal matching

**Extraction layer**
- `callLLM(prompt, mockResponse)` — mock fires when `LLM_PROVIDER` unset OR when no API key is set even if provider is named
- Mock `ExtractedRules` in `lib/extractor/contract.ts` are **imported from** `scripts/seed-benchmark.ts` — do not copy/duplicate them
- `parseInvoiceCSV` returns `ParsedInvoice[]` (array) — one CSV can contain multiple invoices grouped by `invoiceNumber`
- `extractPdfTextFromBuffer(buf)` is exported from `lib/extractor/invoice.ts` for use by the contracts route

**Key data shapes**
- `extractedRulesJson` on `Contract` is a JSON string — always `ExtractedRulesSchema.safeParse(JSON.parse(...))`; use `.issues` not `.errors` (Zod v4)
- `billingPeriod` on `Invoice` is `"YYYY-MM"` string (not Date) — SQLite timezone workaround
- Audit engine uses `AuditInvoice`/`AuditLineItem` from `lib/types.ts`, NOT Prisma model types

**Zod v4** — installed version is `^4.6.7`; use `.safeParse()` + `.issues`; never `.errors`; most online examples target v3
