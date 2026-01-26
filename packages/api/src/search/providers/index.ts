// Search providers registry

import { BraveSearch } from './brave';
import { GeniusSearch } from './genius';
import type { ProviderConfig, SearchResult, LyricsResult } from '../types';

/**
 * Provider class constructor type
 */
type ProviderClass<T> = new (config: ProviderConfig) => T;

/**
 * Provider registry entry
 */
interface ProviderEntry<T> {
  class: ProviderClass<T>;
  envKey: string;
}

/**
 * Search providers registry
 */
export const SEARCH_PROVIDERS = {
  brave: {
    class: BraveSearch,
    envKey: 'BRAVE_API_KEY',
  },
  genius: {
    class: GeniusSearch,
    envKey: 'GENIUS_API_KEY',
  },
} as const satisfies Record<string, ProviderEntry<unknown>>;

/**
 * Available search provider names
 */
export type SearchProviderName = keyof typeof SEARCH_PROVIDERS;

/**
 * Result type mapping for each provider
 */
export type ProviderResultType = {
  brave: SearchResult;
  genius: LyricsResult;
};

// Re-export provider classes
export { BraveSearch } from './brave';
export { GeniusSearch } from './genius';
