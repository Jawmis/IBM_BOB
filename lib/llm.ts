/**
 * LLM Adapter — mock-first, real providers opt-in via .env
 *
 * Usage: callLLM(prompt, mockResponse)
 *   - mockResponse is returned immediately when LLM_PROVIDER is unset or "mock"
 *   - Set LLM_PROVIDER=openai|gemini in .env to use a real provider
 *
 * Each caller supplies its own mockResponse so mock data lives close to the
 * extraction logic, not buried here.
 */

const PROVIDER = process.env.LLM_PROVIDER ?? 'mock'

export async function callLLM(prompt: string, mockResponse: string): Promise<string> {
  if (PROVIDER === 'mock' || (!process.env.OPENAI_API_KEY && !process.env.GEMINI_API_KEY)) {
    return mockResponse
  }

  if (PROVIDER === 'openai') {
    return callOpenAI(prompt)
  }

  if (PROVIDER === 'gemini') {
    return callGemini(prompt)
  }

  // Unknown provider — fall back to mock
  return mockResponse
}

// ---------------------------------------------------------------------------
// OpenAI provider
// ---------------------------------------------------------------------------

async function callOpenAI(prompt: string): Promise<string> {
  const { default: OpenAI } = await import('openai')
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  const response = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          'You are a contract analysis assistant. Output ONLY valid JSON matching the requested schema. No markdown, no explanation.',
      },
      { role: 'user', content: prompt },
    ],
    temperature: 0,
  })
  return response.choices[0]?.message?.content ?? '{}'
}

// ---------------------------------------------------------------------------
// Gemini provider (optional — only imported when LLM_PROVIDER=gemini)
// ---------------------------------------------------------------------------

async function callGemini(prompt: string): Promise<string> {
  // Keep the optional provider out of the build graph; mock/OpenAI deployments
  // do not need the Gemini package installed.
  const loadOptionalModule = new Function('specifier', 'return import(specifier)') as (specifier: string) => Promise<any>
  const { GoogleGenerativeAI } = await loadOptionalModule('@google/generative-ai')
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!)
  const model = genAI.getGenerativeModel({
    model: 'gemini-1.5-flash',
    generationConfig: { responseMimeType: 'application/json' },
  })
  const result = await model.generateContent(prompt)
  return result.response.text()
}
