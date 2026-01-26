// Brave Search API provider

import type { SearchProvider, SearchResult, SearchOptions, ProviderConfig } from '../types';

const BRAVE_API_BASE = 'https://api.search.brave.com/res/v1/web/search';

/**
 * Brave Search provider
 */
export class BraveSearch implements SearchProvider<SearchResult> {
  readonly name = 'brave';
  private apiKey: string;

  constructor(config: ProviderConfig) {
    this.apiKey = config.apiKey;
  }

  /**
   * Search the web
   */
  async search(query: string, options: SearchOptions = {}): Promise<SearchResult[]> {
    const limit = options.limit ?? options.count ?? 5;

    const response = await fetch(
      `${BRAVE_API_BASE}?q=${encodeURIComponent(query)}&count=${limit}`,
      {
        headers: {
          'Accept': 'application/json',
          'X-Subscription-Token': this.apiKey,
        },
      }
    );

    if (!response.ok) {
      throw new Error(`Brave Search error: ${response.status}`);
    }

    const data = await response.json() as {
      web?: {
        results?: Array<{
          title: string;
          url: string;
          description: string;
        }>;
      };
    };

    const results = data.web?.results || [];

    return results.map(result => ({
      title: this.cleanHtml(result.title),
      url: result.url,
      description: this.cleanHtml(result.description),
    }));
  }

  /**
   * Clean HTML entities from text
   */
  private cleanHtml(text: string): string {
    return text
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/<[^>]*>/g, '');
  }
}
