// Constants - Bot configuration values
import type { TwitchConfig } from '../types';

// Default bot configuration
export const DEFAULT_CONFIG: TwitchConfig = {
  clientId: process.env.TWITCH_CLIENT_ID || '',
  clientSecret: process.env.TWITCH_CLIENT_SECRET || '',
  channel: process.env.TWITCH_CHANNEL || 'teseo',
  botUsername: process.env.TWITCH_BOT_USERNAME || 'manolitozurrapa',
  defaultDuration: 90,
  minDuration: 15,
  maxDuration: 90,
  cooldownMs: 30000,
};

// Time intervals
export const INTERVALS = {
  tokenValidation: 30 * 60 * 1000,      // 30 minutes
  tokenRefreshBefore: 60 * 60 * 1000,   // 1 hour before expiry
  complimentTimer: 15 * 60 * 1000,      // 15 minutes
  memoryCleanup: 30 * 60 * 1000,        // 30 minutes
  searchCooldown: 5000,                  // 5 seconds
  botCooldown: 3000,                     // 3 seconds
  summaryInterval: 30 * 60 * 1000,      // 30 minutes for mini-summaries
} as const;

// Tier limits
export const TIER_LIMITS = {
  messages: {
    queen: Infinity,
    broadcaster: Infinity,
    mod: Infinity,
    vip: Infinity,
    T3: Infinity,
    T2: 60,
    T1: 30,
    none: 0,
  },
  searches: {
    queen: 150,
    broadcaster: Infinity,
    mod: 150,
    vip: 150,
    T3: 150,
    T2: 10,
    T1: 0,
    none: 0,
  },
} as const;

// Retry configuration
export const RETRY_CONFIG = {
  maxRetries: 3,
  retryDelayMs: 5000,
} as const;

// Character limits
export const CHAR_LIMITS = {
  response: 400,
  maxResponse: 450,
  topic: 50,
} as const;

// API URLs
export const API_URLS = {
  twitchToken: 'https://id.twitch.tv/oauth2/token',
  twitchValidate: 'https://id.twitch.tv/oauth2/validate',
  twitchHelix: 'https://api.twitch.tv/helix',
  twitchUsers: 'https://api.twitch.tv/helix/users',
  twitchClips: 'https://api.twitch.tv/helix/clips',
  braveSearch: 'https://api.search.brave.com/res/v1/web/search',
} as const;

// AI provider configuration (OpenAI SDK compatible)
export const AI_PROVIDERS = {
  deepseek: { baseURL: 'https://api.deepseek.com', defaultModel: 'deepseek-chat' },
  groq: { baseURL: 'https://api.groq.com/openai/v1', defaultModel: 'llama-3.3-70b-versatile' },
  openai: { baseURL: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini' },
  openrouter: { baseURL: 'https://openrouter.ai/api/v1', defaultModel: 'meta-llama/llama-3.3-70b-instruct' },
} as const;

// Default AI configuration
export const AI_DEFAULTS = {
  provider: 'deepseek',
  maxTokens: 200,
  temperature: 1.3,  // DeepSeek recommends 1.3 for conversation, 1.5 for creative
} as const;
