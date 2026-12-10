import type { LlmSettings } from './llmTypes';

export const LLM_LIMITS = Object.freeze({
  version: 'llm-v1' as const,
  maximumCalls: 100, maximumRetries: 5, maximumOutputBytes: 65_536, maximumResponseTokens: 8_192,
  maximumTotalTokens: 1_000_000, maximumTimeoutMs: 300_000, maximumModelLength: 128, maximumEndpointLength: 256,
  feedbackEntries: 8, maximumPrice: 1_000_000, maximumCost: 10_000, tokensPerPriceUnit: 1_000_000, apiKeyPattern: '^[A-Z][A-Z0-9_]{0,63}$', chatPath: '/v1/chat/completions', tokenEstimateBytes: 4, envelopeBytes: 4_096,
});
/**
 * Sent only to loopback runtimes: asks thinking models to answer directly so the bounded token
 * allowance holds the JSON answer, not hidden reasoning. Ollama reads reasoning_effort; llama.cpp
 * and mlx_lm read chat_template_kwargs. Each runtime ignores the field it does not know.
 */
export const LOCAL_RUNTIME_CONTROLS = Object.freeze({ reasoning_effort: 'none', chat_template_kwargs: Object.freeze({ enable_thinking: false }) });
export function defaultLlmSettings(): LlmSettings {
  return Object.freeze({ version: LLM_LIMITS.version, mode: 'disabled', endpoint: null, sendPermission: false, apiKeyEnv: null,
    pricing: Object.freeze({ inputPerMillion: 0, outputPerMillion: 0 }), maxCost: 0, model: '', candidateRatio: 0.25,
    maxCalls: 8, maxRetries: 1, maxOutputBytes: 16_384, maxResponseTokens: 1_024, maxTotalTokens: 20_000, timeoutMs: 30_000 });
}
