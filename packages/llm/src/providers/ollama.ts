// Ollama local LLM provider

import type { LLMProvider } from '../types';
import { PROVIDERS } from '../types';

export interface OllamaProviderOptions {
  url?: string;
  model?: string;
  timeout?: number;
  temperature?: number;
}

export class OllamaProvider implements LLMProvider {
  readonly name = 'ollama';
  private readonly url: string;
  private readonly model: string;
  private readonly timeout: number;
  private readonly temperature: number;

  constructor(options: OllamaProviderOptions = {}) {
    this.url = options.url || process.env.OLLAMA_URL || PROVIDERS.ollama.baseURL;
    this.model = options.model || process.env.OLLAMA_MODEL || PROVIDERS.ollama.defaultModel;
    this.timeout = options.timeout || parseInt(process.env.OLLAMA_TIMEOUT_MS || '180000', 10);
    this.temperature = options.temperature ?? 0.3;
  }

  async complete(prompt: string, systemPrompt?: string): Promise<string> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    const fullPrompt = systemPrompt ? `${systemPrompt}\n\n${prompt}` : prompt;

    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          prompt: fullPrompt,
          stream: false,
          options: {
            temperature: this.temperature,
            num_predict: 200,
          },
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`Ollama error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json() as { response: string };
      return data.response;
    } catch (error) {
      clearTimeout(timeoutId);

      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`Ollama timeout after ${this.timeout / 1000}s`);
      }
      throw error;
    }
  }
}
