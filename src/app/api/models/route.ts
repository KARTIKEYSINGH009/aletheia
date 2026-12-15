import { NextResponse } from 'next/server';
import { getModelsConfig } from '@/lib/llm';
import { configuredSearchProviders } from '@/lib/search';
import type { ModelsConfigResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

/**
 * Availability truth for the UI. Booleans only — key values never leave
 * the server. `hasGroqKey` means the shared server Groq key (env), not a
 * visitor's BYO key; the explicit aliases say so. When no server LLM key
 * exists the default model is the always-available extractive mode, never
 * an unavailable Groq model the UI would present as ready.
 */
export async function GET() {
  const config = getModelsConfig();
  const hasAnyServerLlmKey =
    config.hasGroqKey ||
    config.hasOpenRouterKey ||
    config.hasAnthropicKey ||
    config.hasLlamaKey;

  const body: ModelsConfigResponse = {
    ...config,
    hasSharedGroqKey: config.hasGroqKey,
    sharedGroqAvailable: config.hasGroqKey,
    hasAnyServerLlmKey,
    keylessExtractiveAvailable: true,
    keylessSearchAvailable: true,
    searchProviders: configuredSearchProviders(),
    defaultModel: hasAnyServerLlmKey ? config.defaultModel : 'extractive:live',
    models: config.models.map((model) =>
      model.provider === 'extractive'
        ? { ...model, available: true }
        : model
    ),
  };

  return NextResponse.json(body, {
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
