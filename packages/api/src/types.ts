// API types and interfaces

/**
 * YouTube video metadata
 */
export interface YouTubeVideo {
  id: string;
  title: string;
  publishedAt: string;
  duration: string;
}

/**
 * YouTube list options
 */
export interface ListVideosOptions {
  maxResults?: number;
}

/**
 * Download progress callback
 */
export interface DownloadProgress {
  percent: number;
  speed: string;
  eta: string;
}

/**
 * Download options
 */
export interface DownloadOptions {
  onProgress?: (progress: DownloadProgress) => void;
  outputDir?: string;
  force?: boolean;
}

/**
 * Twitch configuration
 */
export interface TwitchConfig {
  clientId: string;
  clientSecret: string;
  channel: string;
  botUsername: string;
  accessToken?: string;
  refreshToken?: string;
}

/**
 * Twitch token data
 */
export interface TwitchTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt?: number;
}

/**
 * Twitch clip data
 */
export interface TwitchClip {
  id: string;
  url: string;
  editUrl: string;
}

/**
 * Search result from Brave Search
 */
export interface SearchResult {
  title: string;
  url: string;
  description: string;
}

/**
 * Search options
 */
export interface SearchOptions {
  count?: number;
}
