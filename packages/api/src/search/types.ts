// Search provider types and interfaces

/**
 * Base search result - any search provider
 */
export interface SearchResult {
  title: string;
  url: string;
  description?: string;
}

/**
 * Lyrics search result - text to song (Genius, Musixmatch)
 */
export interface LyricsResult extends SearchResult {
  artist: string;
  confidence: number;
}

/**
 * Audio fingerprint result - audio to song (Shazam, ACRCloud)
 * Reserved for future implementation
 */
export interface AudioFingerprintResult extends SearchResult {
  artist: string;
  confidence: number;
  durationMs?: number;
  timestampMatch?: number;
  isrc?: string;
}

/**
 * Search options
 */
export interface SearchOptions {
  limit?: number;
  /** @deprecated Use limit instead */
  count?: number;
}

/**
 * Provider configuration
 */
export interface ProviderConfig {
  apiKey: string;
}

/**
 * Search provider interface
 */
export interface SearchProvider<T extends SearchResult = SearchResult> {
  readonly name: string;
  search(query: string, options?: SearchOptions): Promise<T[]>;
}
