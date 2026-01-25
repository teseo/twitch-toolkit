// DeepSeek cloud LLM provider with cache and retry

import OpenAI from 'openai';
import type { LLMProvider } from '../types';
import { PROVIDERS } from '../types';
import { withCache } from '../cache';
import { withRetry, RetryableError } from '@toolkit/shared';

export interface DeepSeekProviderOptions {
  apiKey?: string;
  model?: string;
  timeout?: number;
  temperature?: number;
  maxTokens?: number;
  cacheNamespace?: string;
}

export class DeepSeekProvider implements LLMProvider {
  readonly name = 'deepseek';
  private client: OpenAI | null = null;
  private readonly apiKey?: string;
  private readonly model: string;
  private readonly timeout: number;
  private readonly temperature: number;
  private readonly maxTokens: number;
  private readonly cacheNamespace: string;

  constructor(options: DeepSeekProviderOptions = {}) {
    this.apiKey = options.apiKey;
    this.model = options.model || PROVIDERS.deepseek.defaultModel;
    this.timeout = options.timeout || parseInt(process.env.DEEPSEEK_TIMEOUT_MS || '60000', 10);
    this.temperature = options.temperature ?? 0.3;
    this.maxTokens = options.maxTokens ?? 200;
    this.cacheNamespace = options.cacheNamespace || 'deepseek';
  }

  private getClient(): OpenAI {
    if (!this.client) {
      const key = this.apiKey || process.env.DEEPSEEK_API_KEY;
      if (!key) {
        throw new Error('DeepSeek API key is required');
      }
      this.client = new OpenAI({
        apiKey: key,
        baseURL: PROVIDERS.deepseek.baseURL,
      });
    }
    return this.client;
  }

  async complete(prompt: string, systemPrompt?: string): Promise<string> {
    const cacheKey = `${systemPrompt || ''}::${prompt}`;

    const { value } = await withCache(
      cacheKey,
      () => this.fetchWithRetry(prompt, systemPrompt),
      { namespace: this.cacheNamespace }
    );

    return value;
  }

  private async fetchWithRetry(prompt: string, systemPrompt?: string): Promise<string> {
    return withRetry(
      () => this.doFetch(prompt, systemPrompt),
      {
        maxRetries: 3,
        initialDelayMs: 1000,
        maxDelayMs: 8000,
        retryableStatuses: [429, 500, 502, 503, 504],
        onRetry: (attempt, error, delayMs) => {
          console.log(`[DeepSeek] Retry ${attempt}/3: ${error.message}, waiting ${delayMs}ms...`);
        },
      }
    );
  }

  private async doFetch(prompt: string, systemPrompt?: string): Promise<string> {
    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [];

    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }
    messages.push({ role: 'user', content: prompt });

    try {
      const response = await this.getClient().chat.completions.create({
        model: this.model,
        messages,
        temperature: this.temperature,
        max_tokens: this.maxTokens,
      });

      return response.choices[0]?.message?.content || '';
    } catch (error) {
      if (error instanceof OpenAI.APIError) {
        throw new RetryableError(error.message, error.status);
      }
      throw error;
    }
  }
}
