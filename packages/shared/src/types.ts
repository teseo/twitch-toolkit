// Common types shared across the toolkit

/**
 * Word-level timing from transcription
 */
export interface WordTiming {
  word: string;
  startTime: number;
  endTime: number;
  confidence: number;
}

/**
 * Transcript result from audio transcription
 */
export interface TranscriptResult {
  text: string;
  wordTimings: WordTiming[];
  confidence: number;
  durationSeconds: number;
}

/**
 * Chunk of transcript grouped by time window
 */
export interface TranscriptChunk {
  text: string;
  startTime: number;
  endTime: number;
  wordCount: number;
}

/**
 * Highlight score with timing and metadata
 */
export interface HighlightScore {
  chunkIndex: number;
  startTime: number;
  endTime: number;
  startTimeFormatted: string;
  endTimeFormatted: string;
  score: number;
  reason: string;
  text: string;
  tag?: string;
}

/**
 * Source metadata for local files
 */
export interface LocalSourceMetadata {
  source: 'local';
  originalPath: string;
  filename: string;
}

/**
 * Source metadata for YouTube videos
 */
export interface YouTubeSourceMetadata {
  source: 'youtube';
  videoId: string;
}

export type SourceMetadata = LocalSourceMetadata | YouTubeSourceMetadata;

/**
 * Lyrics detection result
 */
export interface LyricsDetectionResult {
  isLyrics: boolean;
  confidence: 'high' | 'medium' | 'low';
  songTitle?: string;
  artist?: string;
}

/**
 * Detected song from lyrics detection
 */
export interface DetectedSong {
  start: string;
  end: string;
  title?: string;
  artist?: string;
  confidence: 'high' | 'medium' | 'low';
}

/**
 * Lyrics statistics
 */
export interface LyricsStats {
  totalChunks: number;
  lyricsChunks: number;
  speechChunks: number;
  lyricsRatio: number;
}

/**
 * Lyrics classification segment
 */
export interface LyricsSegment {
  start: number;
  end: number;
  type: 'lyrics' | 'speech' | 'mixed';
  confidence: number;
  reasoning: string;
}

/**
 * Supported languages
 */
export type SupportedLanguage = 'es' | 'en' | 'af';

/**
 * User role in community
 */
export type UserRole = 'REINA' | 'MOD' | 'VIP' | 'SUB' | 'BOT' | 'viewer';

/**
 * Tier names for access control
 */
export type TierName = 'queen' | 'broadcaster' | 'mod' | 'vip' | 'T3' | 'T2' | 'T1' | 'none';

/**
 * Tier info with limits
 */
export interface TierInfo {
  tier: TierName;
  limit: number;
}
