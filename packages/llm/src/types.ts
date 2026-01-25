// LLM types and interfaces

/**
 * LLM provider interface
 */
export interface LLMProvider {
  readonly name: string;
  complete(prompt: string, systemPrompt?: string): Promise<string>;
}

/**
 * Supported provider names
 */
export type ProviderName = 'ollama' | 'deepseek' | 'groq' | 'openai' | 'openrouter';

/**
 * Provider configuration
 */
export interface ProviderConfig {
  baseURL: string;
  defaultModel: string;
}

/**
 * LLM completion options
 */
export interface CompletionOptions {
  temperature?: number;
  maxTokens?: number;
  timeout?: number;
}

/**
 * LLM response with metadata
 */
export interface LLMResponse {
  content: string;
  tokensUsed?: number;
  fromCache?: boolean;
}

/**
 * Provider configurations
 */
export const PROVIDERS: Record<ProviderName, ProviderConfig> = {
  ollama: {
    baseURL: 'http://localhost:11434/api/generate',
    defaultModel: 'qwen2.5:32b',
  },
  deepseek: {
    baseURL: 'https://api.deepseek.com',
    defaultModel: 'deepseek-chat',
  },
  groq: {
    baseURL: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
  },
  openai: {
    baseURL: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  openrouter: {
    baseURL: 'https://openrouter.ai/api/v1',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct',
  },
};
