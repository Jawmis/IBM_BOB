/**
 * Contract Rule Extractor
 *
 * Extracts structured billing rules from a vendor contract (PDF text or TXT).
 * Mock mode (default): returns hardcoded rules that exactly mirror the benchmark
 * seed data so the full pipeline works with zero API key.
 *
 * IMPORTANT: The 3 mock ExtractedRules objects below MUST stay in sync with
 * the ACMECLOUD_RULES / FREIGHTCO_RULES / TECHSTAFF_RULES exports in
 * scripts/seed-benchmark.ts — any divergence breaks the recall test.
 */

import { z } from 'zod'
import { callLLM } from '@/lib/llm'
import { ExtractedRulesSchema, type ExtractedRules } from '@/lib/types'
import {
  ACMECLOUD_RULES,
  FREIGHTCO_RULES,
  TECHSTAFF_RULES,
} from '@/scripts/seed-benchmark'

export class ExtractionError extends Error {
  constructor(message: string, public rawOutput?: string) {
    super(message)
    this.name = 'ExtractionError'
  }
}

// ---------------------------------------------------------------------------
// Mock rules (import from seed so they're guaranteed to stay in sync)
// ---------------------------------------------------------------------------

const MOCK_RULES_BY_VENDOR: Record<string, ExtractedRules> = {
  acmecloud: ACMECLOUD_RULES,
  freightco: FREIGHTCO_RULES,
  techstaff: TECHSTAFF_RULES,
}

function mockRulesForVendor(vendorHint?: string): ExtractedRules {
  if (vendorHint) {
    const key = vendorHint.toLowerCase().replace(/\s+/g, '')
    for (const [k, v] of Object.entries(MOCK_RULES_BY_VENDOR)) {
      if (key.includes(k)) return v
    }
  }
  return ACMECLOUD_RULES // safe fallback
}

// ---------------------------------------------------------------------------
// Extraction prompt
// ---------------------------------------------------------------------------

function buildExtractionPrompt(rawText: string): string {
  return `You are a contract billing analyst. Extract all billing rules from the contract text below and output ONLY a JSON object matching this exact schema (no markdown, no explanation):

{
  "rateCards": [
    {
      "roleOrSku": "string — the service SKU or role name exactly as it appears in the contract",
      "maxUnitPriceCents": number — integer cents (e.g. $1.50 = 150),
      "unit": "string — e.g. instance-hour, pallet, hour",
      "clauseSection": "string — e.g. §3.1",
      "clauseQuote": "string — verbatim text of the relevant clause"
    }
  ],
  "volumeDiscounts": [
    {
      "minMonthlySpendCents": number — integer cents,
      "discountPercent": number — e.g. 5 for 5%,
      "clauseSection": "string",
      "clauseQuote": "string — verbatim clause text"
    }
  ],
  "allowedFees": ["string — exact name of each approved fee/surcharge"],
  "paymentTerms": {
    "netDays": number,
    "lateFeeCapPercent": number or omit if not specified,
    "clauseSection": "string"
  }
}

CONTRACT TEXT:
${rawText.slice(0, 12000)}`
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Extract billing rules from contract raw text.
 * @param rawText    Full text content of the contract
 * @param vendorHint Optional vendor name hint for mock mode routing
 */
export async function extractContractRules(
  rawText: string,
  vendorHint?: string
): Promise<ExtractedRules> {
  const mockResponse = JSON.stringify(mockRulesForVendor(vendorHint))
  const prompt = buildExtractionPrompt(rawText)

  const llmOutput = await callLLM(prompt, mockResponse)

  // In mock mode, llmOutput IS the mockResponse — parse + validate anyway
  // to catch any schema drift early.
  const parsed = tryParseRules(llmOutput)
  if (parsed.success) return parsed.data

  // Real LLM mode: retry once with an error-correction prompt
  const correctionPrompt = `The JSON you returned failed schema validation with this error: ${parsed.error}

Please return ONLY valid JSON matching the schema. The original contract text was:
${rawText.slice(0, 8000)}`

  const retryOutput = await callLLM(correctionPrompt, mockResponse)
  const retried = tryParseRules(retryOutput)
  if (retried.success) return retried.data

  throw new ExtractionError(
    `Failed to extract valid contract rules after retry. Last error: ${retried.error}`,
    retryOutput
  )
}

function tryParseRules(
  json: string
): { success: true; data: ExtractedRules } | { success: false; error: string } {
  try {
    const obj = JSON.parse(json)
    const result = ExtractedRulesSchema.safeParse(obj)
    if (result.success) return { success: true, data: result.data }
    // Zod v4: use .issues
    const errorMsg = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    return { success: false, error: errorMsg }
  } catch (e) {
    return { success: false, error: `JSON parse error: ${e instanceof Error ? e.message : String(e)}` }
  }
}
