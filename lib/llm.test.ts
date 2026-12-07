import { describe, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ provider: 'openai', openaiKey: 'secret-test-key' as string | undefined }))
vi.mock('@/lib/settings', () => ({ readSettings: () => state }))
vi.mock('openai', () => ({ default: class { chat = { completions: { create: async () => { throw Object.assign(new Error('Incorrect API key secret-test-key'), {status: 401}) } } } } }))
import { callLLM, isMockMode } from './llm'
describe('AI provider boundary', () => {
  it('redacts provider errors before jobs persist them', async () => {
    await expect(callLLM('prompt', 'fallback')).rejects.toThrow('OpenAI request failed (401)')
    await expect(callLLM('prompt', 'fallback')).rejects.not.toThrow('secret-test-key')
  })
  it('uses mock data when the selected provider has no key', async () => {
    state.openaiKey=undefined
    expect(isMockMode()).toBe(true)
    expect(await callLLM('prompt','fallback')).toBe('fallback')
    state.openaiKey='secret-test-key'
  })
})
