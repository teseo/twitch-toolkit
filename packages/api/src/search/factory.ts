// Search provider factory

import type { SearchProvider, SearchResult, ProviderConfig } from './types';
import { SEARCH_PROVIDERS, type SearchProviderName, type ProviderResultType } from './providers';

/**
 * Factory options
 */
export interface CreateSearchProviderOptions extends Partial<ProviderConfig> {}

/**
 * Create a search provider by name
 *
 * @example
 * ```typescript
 * const brave = createSearchProvider('brave', { apiKey: 'xxx' });
 * const results = await brave.search('hello world');
 *
 * const genius = createSearchProvider('genius');  // Uses GENIUS_API_KEY env
 * const songs = await genius.search('lyrics fragment');
 * ```
 */
export function createSearchProvider<N extends SearchProviderName>(
  name: N,
  options: CreateSearchProviderOptions = {}
): SearchProvider<ProviderResultType[N]> {
  const config = SEARCH_PROVIDERS[name];

  if (!config) {
    throw new Error(`Unknown search provider: ${name}`);
  }

  const apiKey = options.apiKey ?? process.env[config.envKey];

  if (!apiKey) {
    throw new Error(
      `Missing API key for ${name}. Set ${config.envKey} environment variable or pass apiKey option.`
    );
  }

  return new config.class({ apiKey }) as SearchProvider<ProviderResultType[N]>;
}

/**
 * Get list of available provider names
 */
export function getAvailableProviders(): SearchProviderName[] {
  return Object.keys(SEARCH_PROVIDERS) as SearchProviderName[];
}

/**
 * Check if a provider is available (has API key configured)
 */
export function isProviderAvailable(name: SearchProviderName): boolean {
  const config = SEARCH_PROVIDERS[name];
  return config && !!process.env[config.envKey];
}
