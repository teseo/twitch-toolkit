// Genius API provider for lyrics search

import type { SearchProvider, LyricsResult, SearchOptions, ProviderConfig } from '../types';

const GENIUS_API_BASE = 'https://api.genius.com';

interface GeniusHit {
  result: {
    title: string;
    url: string;
    primary_artist: {
      name: string;
    };
  };
}

interface GeniusResponse {
  response: {
    hits: GeniusHit[];
  };
}

/**
 * Genius Search provider for lyrics identification
 */
export class GeniusSearch implements SearchProvider<LyricsResult> {
  readonly name = 'genius';
  private apiKey: string;

  constructor(config: ProviderConfig) {
    this.apiKey = config.apiKey;
  }

  /**
   * Search for songs by lyrics
   */
  async search(query: string, options: SearchOptions = {}): Promise<LyricsResult[]> {
    const limit = options.limit ?? options.count ?? 5;

    const response = await fetch(
      `${GENIUS_API_BASE}/search?q=${encodeURIComponent(query)}`,
      {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
        },
      }
    );

    if (!response.ok) {
      throw new Error(`Genius API error: ${response.status}`);
    }

    const data = await response.json() as GeniusResponse;
    const hits = data.response?.hits || [];

    return hits.slice(0, limit).map((hit, index) => ({
      title: hit.result.title,
      artist: hit.result.primary_artist.name,
      url: hit.result.url,
      confidence: this.calculateConfidence(index, hits.length),
    }));
  }

  /**
   * Calculate confidence based on result position
   * First result = 1.0, decreasing by 0.1 for each subsequent result
   */
  private calculateConfidence(index: number, _total: number): number {
    return Math.max(0.5, 1.0 - (index * 0.1));
  }
}
