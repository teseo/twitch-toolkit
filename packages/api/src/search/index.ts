// @toolkit/api/search - Search providers

// Types
export type {
  SearchResult,
  LyricsResult,
  AudioFingerprintResult,
  SearchOptions,
  ProviderConfig,
  SearchProvider,
} from './types';

// Provider classes
export {
  BraveSearch,
  GeniusSearch,
  SEARCH_PROVIDERS,
  type SearchProviderName,
  type ProviderResultType,
} from './providers';

// Factory
export {
  createSearchProvider,
  getAvailableProviders,
  isProviderAvailable,
  type CreateSearchProviderOptions,
} from './factory';
