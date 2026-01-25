// LLM provider factory

import type { LLMProvider, ProviderName } from './types';
import { OllamaProvider } from './providers/ollama';
import { DeepSeekProvider } from './providers/deepseek';
import { OpenAICompatibleProvider } from './providers/openai-compatible';
import { PROVIDERS } from './types';

export interface CreateProviderOptions {
  apiKey?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  timeout?: number;
  cacheNamespace?: string;
}

/**
 * Create an LLM provider by name
 */
export function createProvider(
  name: ProviderName,
  options: CreateProviderOptions = {}
): LLMProvider {
  switch (name) {
    case 'ollama':
      return new OllamaProvider({
        model: options.model,
        timeout: options.timeout,
        temperature: options.temperature,
      });

    case 'deepseek':
      return new DeepSeekProvider({
        apiKey: options.apiKey,
        model: options.model,
        temperature: options.temperature,
        maxTokens: options.maxTokens,
        cacheNamespace: options.cacheNamespace,
      });

    case 'groq':
    case 'openai':
    case 'openrouter':
      if (!options.apiKey) {
        throw new Error(`${name} requires an API key`);
      }
      return new OpenAICompatibleProvider({
        name,
        apiKey: options.apiKey,
        baseURL: PROVIDERS[name].baseURL,
        model: options.model || PROVIDERS[name].defaultModel,
        temperature: options.temperature,
        maxTokens: options.maxTokens,
      });

    default:
      throw new Error(`Unknown provider: ${name}`);
  }
}

/**
 * Get default provider name from environment
 */
export function getDefaultProviderName(): ProviderName {
  const envProvider = Bun.env.LLM_PROVIDER?.toLowerCase();
  if (envProvider === "ollama" || envProvider === "deepseek") {
    return envProvider;
  }
  throw new Error("LLM_PROVIDER env required. Set to 'ollama' or 'deepseek'");
}

/**
 * Get default provider from environment
 */
export function getDefaultProvider(): LLMProvider {
  const name = (process.env.LLM_PROVIDER || 'ollama') as ProviderName;
  const apiKey = process.env.LLM_API_KEY || process.env.DEEPSEEK_API_KEY || process.env.AI_API_KEY;
  const model = process.env.LLM_MODEL || process.env.AI_MODEL;
  const temperature = process.env.LLM_TEMPERATURE ? parseFloat(process.env.LLM_TEMPERATURE) : undefined;

  return createProvider(name, { apiKey, model, temperature });
}
