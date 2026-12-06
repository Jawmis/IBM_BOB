# LedgerGuard

LedgerGuard checks vendor invoices against contract billing rules, flags potential overcharges, and prepares dispute email drafts.

## Run locally

```bash
npm install
npx prisma db push
npx prisma generate
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Use **Load demo data** to seed and audit the included benchmark, or add a vendor and upload a contract (PDF/TXT) followed by invoices (CSV/PDF).

The application runs in mock LLM mode by default and does not require an API key. Set `LLM_PROVIDER=openai` and `OPENAI_API_KEY` to enable OpenAI prose/extraction. All audit calculations are deterministic and money is stored in integer cents.

## Checks

```bash
npm test
npm run build
```

See [AGENTS.md](./AGENTS.md) for repository conventions and additional commands.
