// Bot-specific types
// Re-exports de paquetes compartidos + tipos específicos del bot

import type { SupportedLanguage, TierName, TierInfo } from '@toolkit/shared';
import type { SearchResult, TwitchConfig as BaseTwitchConfig } from '@toolkit/api';

// Re-export shared types
export type { SupportedLanguage, TierName, TierInfo, SearchResult };

// ===========================================
// COMMUNITY TYPES
// ===========================================

export type UserRole = 'REINA 👸' | 'MOD 🛡️' | 'VIP 👑' | 'SUB ⭐' | 'BOT 🤖' | 'viewer';

export type EmoteCategory = 'happy' | 'love' | 'clap' | 'sad' | 'funny' | 'rock';

export interface Community {
  reina: string[];
  mods: string[];
  vips: string[];
  subs: string[];
  gifters: Record<string, number>;
  bots: string[];
}

export interface Emotes {
  happy: string[];
  love: string[];
  clap: string[];
  sad: string[];
  funny: string[];
  rock: string[];
}

// ===========================================
// MEMORY TYPES
// ===========================================

export interface UserMemory {
  lastTopics: string[];
  lastInteraction: string | null;
  interactionCount: number;
}

export interface WatchStreak {
  streak: number;
  lastSeen: string;
  maxStreak: number;
}

export interface MemoryStats {
  totalSearches: number;
  totalInteractions: number;
  botStartedAt: string | null;
}

export interface MemoryData {
  users: Record<string, UserMemory>;
  watchStreaks: Record<string, WatchStreak>;
  stats: MemoryStats;
}

// ===========================================
// AI TYPES
// ===========================================

export interface AIResponse {
  response: string;
  debug: {
    userPrompt: string;
    systemPrompt: string;
    braveResults: SearchResult[];
  };
}

// ===========================================
// DISCORD TYPES
// ===========================================

export interface ClipData {
  url: string;
  title?: string;
  creator: string;
  duration: number;
}

export interface DiscordEmbed {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  fields?: Array<{
    name: string;
    value: string;
    inline?: boolean;
  }>;
  thumbnail?: { url: string };
  image?: { url: string };
  footer?: { text: string };
  timestamp?: string;
}

// ===========================================
// LOGGING TYPES
// ===========================================

export type LogAction = 'fact' | 'llm' | 'llm+search' | 'clip' | 'system';

export interface LogEntry {
  timestamp: string;
  user: string;
  command: string;
  result: string;
  action: LogAction;
  tier: TierName | null;
  used: number | null;
  limit: number | null;
  watched: boolean;
  searchQuery?: string;
  braveResults?: SearchResult[];
  groqPrompt?: string;
}

// ===========================================
// USAGE TYPES
// ===========================================

export interface UserUsage {
  tier: number;
  used: number;
  limit: number;
  timestamps: string[];
  searches?: number;
}

export interface UsageData {
  startedAt: string;
  users: Record<string, UserUsage>;
}

// ===========================================
// LITERALES TYPES
// ===========================================

export interface MultiLangText {
  es: string;
  en: string;
  af: string;
}

export interface MultiLangArray {
  es: string[];
  en: string[];
  af: string[];
}

export interface MultiLangMessages {
  es: Record<string, string>;
  en: Record<string, string>;
  af: Record<string, string>;
}

export interface Literales {
  system_prompt: MultiLangText;
  facts: MultiLangArray;
  piropos: MultiLangArray;
  fallback_ia: MultiLangText;
  idiomas: Record<string, string>;
  mensajes_bot: MultiLangMessages;
}

// ===========================================
// STREAM SUMMARY TYPES
// ===========================================

export type StreamEventType = 'clip' | 'sub' | 'resub' | 'subgift' | 'mysterygift' | 'raid' | 'bits' | 'search' | 'command';

export interface StreamEvent {
  type: StreamEventType;
  timestamp: string;
  username: string;
  data: Record<string, string | number | undefined>;
}

export interface MiniSummary {
  periodStart: string;
  periodEnd: string;
  summary: string;
  eventCount: number;
}

export interface StreamSummaryData {
  streamStartedAt: string;
  events: StreamEvent[];
  miniSummaries: MiniSummary[];
  activeUsers: Set<string>;
}

// ===========================================
// BOT PERSONALITY
// ===========================================

export interface BotPersonality {
  name: string;
  backstory: string;
  tone: string;
  language: SupportedLanguage;
  catchphrases: string[];
  boundaries: string[];
  specialUsers?: Record<string, string>;
}

export interface ChannelContext {
  streamer: string;
  theme: string;
  community: string;
  norms: string[];
  inJokes: string[];
}

// ===========================================
// CONFIG (extendiendo la base)
// ===========================================

export interface TwitchConfig extends BaseTwitchConfig {
  defaultDuration?: number;
  minDuration?: number;
  maxDuration?: number;
  cooldownMs?: number;
}
