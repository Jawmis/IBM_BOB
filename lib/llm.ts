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

import { readSettings } from '@/lib/settings';

export function isMockMode() {
  const settings = readSettings(); const PROVIDER = settings.provider;
  return (
    !["openai", "gemini"].includes(PROVIDER) ||
    !(PROVIDER === "openai"
      ? settings.openaiKey
      : settings.geminiKey)
  );
}

export async function callLLM(
  prompt: string,
  mockResponse: string,
  format: "json" | "text" = "json",
): Promise<string> {
  const PROVIDER = readSettings().provider;
  if (isMockMode()) {
    return mockResponse;
  }

  if (PROVIDER === "openai") {
    try { return await callOpenAI(prompt, format); }
    catch (error) {
      const status = (error as { status?: number }).status;
      throw new Error(`OpenAI request failed${typeof status === 'number' ? ` (${status})` : ''}. Check the provider key and network settings.`);
    }
  }

  if (PROVIDER === "gemini") {
    return callGemini(prompt, format);
  }

  // Unknown provider — fall back to mock
  return mockResponse;
}

// ---------------------------------------------------------------------------
// OpenAI provider
// ---------------------------------------------------------------------------

async function callOpenAI(
  prompt: string,
  format: "json" | "text",
): Promise<string> {
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({
    apiKey: readSettings().openaiKey,
    timeout: 30000,
    maxRetries: 1,
  });
  const response = await client.chat.completions.create({
    model: "gpt-4o-mini",
    ...(format === "json"
      ? { response_format: { type: "json_object" as const } }
      : {}),
    messages: [
      {
        role: "system",
        content:
          format === "json"
            ? "Output ONLY valid JSON matching the requested schema."
            : "Write only the requested email text. Preserve all amounts and references exactly.",
      },
      { role: "user", content: prompt },
    ],
    temperature: 0,
  });
  return response.choices[0]?.message?.content ?? "{}";
}

// ---------------------------------------------------------------------------
// Gemini provider (optional — only imported when LLM_PROVIDER=gemini)
// ---------------------------------------------------------------------------

async function callGemini(
  prompt: string,
  format: "json" | "text",
): Promise<string> {
  const model = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": readSettings().geminiKey!,
      },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType:
            format === "json" ? "application/json" : "text/plain",
        },
      }),
    },
  );
  if (!response.ok)
    throw new Error(`Gemini request failed (${response.status})`);
  const result = await response.json();
  const text = result.candidates?.[0]?.content?.parts
    ?.map((part: { text?: string }) => part.text ?? "")
    .join("");
  if (!text) throw new Error("Gemini returned no content");
  return text;
}
