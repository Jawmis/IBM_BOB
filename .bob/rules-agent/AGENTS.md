# Project Coding Rules (Non-Obvious Only)

- Import DB client from `lib/prisma.ts` — never `new PrismaClient()` directly (Prisma 7 requires adapter injection)
- `PrismaBetterSqlite3` (camelCase) takes `{ url: string }` config — NOT a `Database` instance (changed in v7)
- Prisma 7 config: `prisma7.config.ts` — datasource URL lives there, not in schema
- Generated types: `@/app/generated/prisma/client` — `@/` alias resolves to project root (not `src/`)
- `{ adapter } as any` in `lib/prisma.ts` is intentional — do not remove the cast
- All money is integer cents — `Math.round` only; never `/ 100` or `.toFixed(2)` in business logic
- `lib/audit-engine/` rules are pure sync — zero async, zero Prisma, zero LLM; `runAudit` returns `AuditFindingInput[]` from `lib/types.ts` (not Prisma types)
- `runAndPersistAudit` in `lib/audit-runner.ts` deletes old findings then creates new ones — re-auditing replaces, not appends
- `DUPLICATE_BILLING` cross-invoice check uses sorted line-item signatures, NOT `subtotalCents` — same subtotal with different line items does NOT trigger it
- `billingPeriod` comparisons use plain string equality — never Date arithmetic
- Mock `ExtractedRules` in `lib/extractor/contract.ts` are **imported from** `scripts/seed-benchmark.ts` — do not duplicate; any divergence breaks the recall test
- `callLLM(prompt, mockResponse)` — mock fires when `LLM_PROVIDER` unset OR when no API key is set even if provider is named
- `parseInvoiceCSV` returns `ParsedInvoice[]` (array, not single) — one CSV groups multiple invoices by `invoiceNumber`
- `seedBenchmark()` resets `_idCounter = 1` — deterministic only when called fresh; don't call it twice in one test file
- Next.js 16: dynamic route params are `Promise<{...}>` — always `await context.params` before destructuring
- `"type": "module"` — use `import.meta.dirname`, no `require()`; `@google/generative-ai` not installed, Gemini uses `import('...' as any)`
- Zod v4: use `.safeParse()` + `.issues` — never `.errors`
