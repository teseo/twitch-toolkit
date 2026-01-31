import './env.js';

import tmi, { type ChatUserstate } from 'tmi.js';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { resolve } from 'path';
import {
  TwitchTokenManager,
  TwitchApi,
  BraveSearch,
} from '@toolkit/api';

import { MemoryManager } from './managers/memory';
import { StreamSummaryManager } from './managers/stream-summary';
import { AIService } from './services/ai';
import { DiscordService } from './services/discord';
import { log, logSearch, getTimestamp } from './utils/logger';
import { DEFAULT_CONFIG, INTERVALS, TIER_LIMITS, CHAR_LIMITS } from './config/constants';
import { detectLanguage, parseClipCommand, getTierNumber, sleep } from './utils/helpers';
import type { TierInfo, TierName, UsageData, SupportedLanguage, Community, Emotes } from './types';

// ===========================================
// COMMUNITY CONFIGURATION
// ===========================================

// Load community configuration (if exists)
let COMMUNITY: Community = { queen: [], mods: [], vips: [], subs: [], gifters: {}, bots: [] };
let EMOTES: Emotes = { happy: [], love: [], clap: [], sad: [], funny: [], rock: [] };
let VIP_USERS: string[] = [];
let WATCHED_USERS: string[] = [];

const BOT_DIR = resolve(import.meta.dir, '..');
const COMMUNITY_PATH = resolve(BOT_DIR, 'config/community.json');

try {
  if (existsSync(COMMUNITY_PATH)) {
    const communityData = JSON.parse(readFileSync(COMMUNITY_PATH, 'utf-8'));
    COMMUNITY = communityData.community || COMMUNITY;
    EMOTES = communityData.emotes || EMOTES;
    VIP_USERS = communityData.vipUsers || [];
    WATCHED_USERS = communityData.watchedUsers || [];
    console.log('📋 Community loaded from community.json');
  } else {
    console.warn('⚠️ config/community.json not found, using default values');
  }
} catch (err) {
  console.warn('⚠️ Error loading community.json:', err);
}

// ===========================================
// INITIALIZATION
// ===========================================

const CONFIG = { ...DEFAULT_CONFIG };

// Token Manager
const tokenManager = new TwitchTokenManager({
  config: {
    clientId: CONFIG.clientId,
    clientSecret: CONFIG.clientSecret,
    channel: CONFIG.channel,
    botUsername: CONFIG.botUsername,
  },
});

// Memory Manager
const memoryManager = new MemoryManager(COMMUNITY, EMOTES);

// AI Service
const AI_PROVIDER_NAME = process.env.AI_PROVIDER || 'deepseek';
const aiService = new AIService(
  {
    apiKey: process.env.AI_API_KEY || '',
    provider: AI_PROVIDER_NAME,
    model: process.env.AI_MODEL,
    temperature: process.env.AI_TEMPERATURE ? parseFloat(process.env.AI_TEMPERATURE) : undefined,
  },
  memoryManager
);

// Search Service
const searchService = process.env.BRAVE_API_KEY
  ? new BraveSearch({ apiKey: process.env.BRAVE_API_KEY })
  : null;

// Discord Service
const discordService = new DiscordService({
  webhookUrl: process.env.DISCORD_WEBHOOK_URL || '',
});
discordService.setMemoryManager(memoryManager);

// Stream Summary Manager
const streamSummaryManager = new StreamSummaryManager({
  apiKey: process.env.AI_API_KEY || '',
  provider: AI_PROVIDER_NAME,
  model: process.env.AI_MODEL,
});

// ===========================================
// GLOBAL STATE
// ===========================================

const userLanguages: Record<string, SupportedLanguage> = {};
const searchCooldowns: Record<string, number> = {};
const SEARCH_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes

let lastClipTime = 0;
let lastBotResponseGlobal = 0;
let lastSearchGlobal = 0;

// Queens (VIP users)
let mariajoLastSeen = 0;
let glorimar97LastSeen = 0;
let complimentInterval: NodeJS.Timeout | null = null;
let lastComplimentTarget: string | null = null;

// ===========================================
// USAGE PERSISTENCE
// ===========================================

const dataDir = resolve(BOT_DIR, 'data');
if (!existsSync(dataDir)) {
  mkdirSync(dataDir, { recursive: true });
}

const sessionTimestamp = new Date();
const usageFileName = `usage_${sessionTimestamp.toISOString().replace(/[:.]/g, '-').slice(0, 19)}.json`;
const usageFilePath = resolve(dataDir, usageFileName);

const usageData: UsageData = {
  startedAt: sessionTimestamp.toISOString().slice(0, 19),
  users: {},
};

function saveUsageData(): void {
  writeFileSync(usageFilePath, JSON.stringify(usageData, null, 2));
}

console.log(`New session: ${usageFileName}`);

// ===========================================
// HELPER FUNCTIONS
// ===========================================

function getUserLang(username: string): SupportedLanguage {
  return userLanguages[username] || 'es';
}

function setUserLang(username: string, lang: SupportedLanguage): void {
  userLanguages[username] = lang;
}

function msg(key: string, username: string, replacements: Record<string, string | number> = {}): string {
  return aiService.getMessage(key, getUserLang(username), replacements);
}

function getUsedMessages(username: string): number {
  return usageData.users[username]?.used || 0;
}

function getUsedSearches(username: string): number {
  if (searchCooldowns[username]) {
    const elapsed = Date.now() - searchCooldowns[username];
    if (elapsed >= SEARCH_COOLDOWN_MS) {
      if (usageData.users[username]) {
        usageData.users[username].searches = 0;
        saveUsageData();
      }
      delete searchCooldowns[username];
      console.log(`🔄 Cooldown expired for ${username}, searches reset`);
    }
  }
  return usageData.users[username]?.searches || 0;
}

function isInSearchCooldown(username: string): { inCooldown: boolean; remainingMin: number } {
  if (!searchCooldowns[username]) {
    return { inCooldown: false, remainingMin: 0 };
  }
  const elapsed = Date.now() - searchCooldowns[username];
  if (elapsed >= SEARCH_COOLDOWN_MS) {
    delete searchCooldowns[username];
    return { inCooldown: false, remainingMin: 0 };
  }
  const remainingMs = SEARCH_COOLDOWN_MS - elapsed;
  return { inCooldown: true, remainingMin: Math.ceil(remainingMs / 60000) };
}

function setSearchCooldown(username: string): void {
  searchCooldowns[username] = Date.now();
  console.log(`⏰ Search cooldown activated for ${username} (10 min)`);
}

function incrementUsage(username: string, tierNum: number, limit: number): number {
  const timestamp = getTimestamp();
  if (!usageData.users[username]) {
    usageData.users[username] = { tier: tierNum, used: 0, limit: limit, timestamps: [] };
  }
  usageData.users[username].used++;
  usageData.users[username].tier = tierNum;
  usageData.users[username].limit = limit;
  if (!usageData.users[username].timestamps) {
    usageData.users[username].timestamps = [];
  }
  usageData.users[username].timestamps.push(timestamp);
  saveUsageData();

  checkUsageSpeedAlert(username, limit);

  return usageData.users[username].used;
}

function incrementSearchUsage(username: string): number {
  if (!usageData.users[username]) {
    usageData.users[username] = { tier: 0, used: 0, limit: 0, timestamps: [], searches: 0 };
  }
  if (!usageData.users[username].searches) {
    usageData.users[username].searches = 0;
  }
  usageData.users[username].searches!++;
  saveUsageData();
  return usageData.users[username].searches!;
}

// ===========================================
// TIER SYSTEM
// ===========================================

function getUserTier(userstate: ChatUserstate): TierInfo {
  const username = userstate.username?.toLowerCase() || '';

  if (userstate.badges?.broadcaster === '1') return { tier: 'broadcaster', limit: TIER_LIMITS.messages.broadcaster };

  if (VIP_USERS.includes(username)) {
    return { tier: 'queen', limit: TIER_LIMITS.messages.queen };
  }
  if (userstate.mod === true) return { tier: 'mod', limit: TIER_LIMITS.messages.mod };
  if (userstate.badges?.vip === '1') return { tier: 'vip', limit: TIER_LIMITS.messages.vip };
  if (userstate.badges?.subscriber) {
    const subTier = userstate.badges.subscriber;
    if (subTier === '3000') return { tier: 'T3', limit: TIER_LIMITS.messages.T3 };
    if (subTier === '2000') return { tier: 'T2', limit: TIER_LIMITS.messages.T2 };
    return { tier: 'T1', limit: TIER_LIMITS.messages.T1 };
  }
  return { tier: 'none', limit: TIER_LIMITS.messages.none };
}

function getSearchTier(userstate: ChatUserstate): TierInfo {
  const username = userstate.username?.toLowerCase() || '';

  if (userstate.badges?.broadcaster === '1') return { tier: 'broadcaster', limit: TIER_LIMITS.searches.broadcaster };

  if (VIP_USERS.includes(username)) {
    return { tier: 'queen', limit: TIER_LIMITS.searches.queen };
  }
  if (userstate.mod === true) return { tier: 'mod', limit: TIER_LIMITS.searches.mod };
  if (userstate.badges?.vip === '1') return { tier: 'vip', limit: TIER_LIMITS.searches.vip };
  if (userstate.badges?.subscriber) {
    const subTier = userstate.badges.subscriber;
    if (subTier === '3000') return { tier: 'T3', limit: TIER_LIMITS.searches.T3 };
    if (subTier === '2000') return { tier: 'T2', limit: TIER_LIMITS.searches.T2 };
    return { tier: 'T1', limit: TIER_LIMITS.searches.T1 };
  }
  return { tier: 'none', limit: TIER_LIMITS.searches.none };
}

// ===========================================
// ALERTS
// ===========================================

let alertClient: tmi.Client | null = null;
let alertChannel: string | null = null;

function setAlertClient(tmiClient: tmi.Client, channel: string): void {
  alertClient = tmiClient;
  alertChannel = channel;
}

function checkUsageSpeedAlert(username: string, limit: number): void {
  const userData = usageData.users[username];
  if (!userData || limit === Infinity) return;

  const timestamps = userData.timestamps || [];
  const used = userData.used;
  const halfLimit = Math.floor(limit / 2);

  if (used >= halfLimit && timestamps.length >= halfLimit) {
    const firstTs = timestamps[0];
    const lastTs = timestamps[timestamps.length - 1];

    const toMinutes = (ts: string): number => {
      const [h, m, s] = ts.split(':').map(Number);
      return h * 60 + m + s / 60;
    };

    const diffMin = toMinutes(lastTs) - toMinutes(firstTs);

    if (diffMin < 30 && used === halfLimit) {
      const time = getTimestamp();

      if (WATCHED_USERS.includes(username)) {
        console.log(`[${time}] 🚨 ALERTA: ${username} ha gastado ${used}/${limit} mensajes en ${Math.round(diffMin)} min`);
      }

      if (alertClient && alertChannel) {
        alertClient.say(alertChannel, `@${username} ${msg('alerta_uso_rapido', username, { used, limit, minutes: Math.round(diffMin) })}`);
      }
    }
  }
}

// ===========================================
// COMPLIMENTS TIMER
// ===========================================

function startComplimentTimer(tmiClient: tmi.Client, channel: string): void {
  if (complimentInterval) return;

  complimentInterval = setInterval(() => {
    const now = Date.now();
    const thirtyMin = 30 * 60 * 1000;

    const mariajoActive = now - mariajoLastSeen <= thirtyMin;
    const glorimar97Active = now - glorimar97LastSeen <= thirtyMin;

    if (!mariajoActive && !glorimar97Active) {
      return;
    }

    let target: string;
    if (mariajoActive && glorimar97Active) {
      target = lastComplimentTarget === 'mariajosobrasada' ? 'glorimar97' : 'mariajosobrasada';
    } else if (mariajoActive) {
      target = 'mariajosobrasada';
    } else {
      target = 'glorimar97';
    }
    lastComplimentTarget = target;

    const targetLang = getUserLang(target);
    const compliment = aiService.getRandomCompliment(targetLang);
    if (!compliment) {
      console.log('[COMPLIMENT] Skipped - no compliments configured');
      return;
    }
    const message = `@${target} ${compliment}`;
    tmiClient.say(channel, message);
    console.log(`[COMPLIMENT] ${message}`);
  }, INTERVALS.complimentTimer);
}

// ===========================================
// PERMISSIONS
// ===========================================

function hasPermission(userstate: ChatUserstate): boolean {
  return (
    userstate.badges?.broadcaster === '1' ||
    userstate.mod === true ||
    userstate.badges?.vip === '1'
  );
}

function isOnCooldown(): number | false {
  const now = Date.now();
  if (now - lastClipTime < (CONFIG.cooldownMs || 30000)) {
    const remaining = Math.ceil(((CONFIG.cooldownMs || 30000) - (now - lastClipTime)) / 1000);
    return remaining;
  }
  return false;
}

// ===========================================
// SEARCH HANDLER
// ===========================================

async function handleSearch(
  client: tmi.Client,
  channel: string,
  userstate: ChatUserstate,
  query: string,
  cmdLog: string
): Promise<void> {
  const username = userstate.username?.toLowerCase() || '';
  const { tier, limit } = getSearchTier(userstate);
  const usedSearches = getUsedSearches(username);
  const logOpts = { tier: tier as TierName, used: usedSearches, limit, watched: WATCHED_USERS.includes(username) };

  if (!searchService) {
    log(userstate.username || '', cmdLog, 'NO_API_KEY', { ...logOpts, action: 'system' });
    client.say(channel, `@${userstate.username} ${msg('busca_no_api', username)}`);
    return;
  }

  if (limit === 0) {
    log(userstate.username || '', cmdLog, 'NO_TIER', { ...logOpts, action: 'system' });
    client.say(channel, `@${userstate.username} ${msg('busca_no_tier', username)}`);
    return;
  }

  const cooldownStatus = isInSearchCooldown(username);
  if (cooldownStatus.inCooldown) {
    log(userstate.username || '', cmdLog, 'SEARCH_COOLDOWN', { ...logOpts, action: 'system' });
    client.say(channel, `@${userstate.username} ${msg('busca_en_cooldown', username, { minutes: cooldownStatus.remainingMin })}`);
    return;
  }

  if (limit !== Infinity && usedSearches >= limit) {
    setSearchCooldown(username);
    log(userstate.username || '', cmdLog, 'LIMIT_REACHED', { ...logOpts, action: 'system' });
    client.say(channel, `@${userstate.username} ${msg('busca_limite', username, { limit })}`);
    return;
  }

  const now = Date.now();
  if (now - lastSearchGlobal < INTERVALS.searchCooldown) {
    log(userstate.username || '', cmdLog, 'COOLDOWN', { ...logOpts, action: 'system' });
    client.say(channel, `@${userstate.username} ${msg('busca_cooldown', username)}`);
    return;
  }

  if (!query) {
    log(userstate.username || '', cmdLog, 'NO_QUERY', { ...logOpts, action: 'system' });
    client.say(channel, `@${userstate.username} ${msg('busca_sin_query', username)}`);
    return;
  }

  lastSearchGlobal = now;

  if (limit !== Infinity) {
    incrementSearchUsage(username);
  }

  // Track search for summary
  streamSummaryManager.trackSearch(username, query);

  try {
    const startTotal = Date.now();
    const startBrave = Date.now();
    const results = await searchService.search(query);
    const endBrave = Date.now();
    const timeBrave = endBrave - startBrave;

    if (!results || results.length === 0) {
      log(userstate.username || '', cmdLog, 'NO_RESULTS', { ...logOpts, action: 'system' });
      client.say(channel, `@${userstate.username} ${msg('busca_sin_resultados', username)}`);
      return;
    }

    const timings: { llm?: number } = {};
    const userLang = getUserLang(username);
    const { response, debug } = await aiService.askWithSearch(query, results, username, timings, userLang);
    const finalResponse = response.slice(0, CHAR_LIMITS.response);
    const endTotal = Date.now();
    const timeTotal = endTotal - startTotal;

    logSearch(query, results, debug.userPrompt, response, {
      brave: timeBrave,
      llm: timings.llm || 0,
      total: timeTotal,
    }, AI_PROVIDER_NAME);

    log(userstate.username || '', cmdLog, finalResponse, {
      ...logOpts,
      action: 'llm+search',
      searchQuery: query,
      braveResults: debug.braveResults,
      groqPrompt: debug.userPrompt,
    });
    client.say(channel, `@${userstate.username} ${finalResponse}`);
  } catch (error) {
    console.error('Search error:', (error as Error).message);
    log(userstate.username || '', cmdLog, `ERROR: ${(error as Error).message}`, { ...logOpts, action: 'system' });
    client.say(channel, `@${userstate.username} ${msg('busca_error', username)}`);
  }
}

// ===========================================
// BOT SETUP
// ===========================================

async function main() {
  // Load and validate tokens
  await tokenManager.load();
  const valid = await tokenManager.validate();

  if (!valid) {
    console.error('❌ Could not load tokens. Run: bun run auth');
    process.exit(1);
  }

  const accessToken = tokenManager.getAccessToken()!;

  let client = new tmi.Client({
    options: { debug: false },
    identity: {
      username: CONFIG.botUsername,
      password: `oauth:${accessToken}`,
    },
    channels: [CONFIG.channel],
  });

  // Twitch API
  const twitchApi = new TwitchApi({
    clientId: CONFIG.clientId,
    accessToken,
  });

  // Token refresh handler
  tokenManager.on('tokenRefreshed', async (tokens) => {
    console.log('🔄 Token refreshed, reconnecting chat client...');
    try {
      await client.disconnect();
      client = new tmi.Client({
        options: { debug: false },
        identity: {
          username: CONFIG.botUsername,
          password: `oauth:${tokens.accessToken}`,
        },
        channels: [CONFIG.channel],
      });
      await client.connect();
      twitchApi.setAccessToken(tokens.accessToken);
      console.log('✅ Client reconnected with new token');
    } catch (err) {
      console.error('❌ Error reconnecting client:', (err as Error).message);
    }
  });

  tokenManager.on('authRequired', async () => {
    console.error('🚨 CRITICAL: Manual re-authentication required');
    if (discordService.hasWebhook()) {
      await discordService.sendEmergencyNotification('🚨 CRITICAL: Bot needs manual re-authentication. Run: bun run auth');
    }
  });

  tokenManager.on('refreshFailed', async (err: Error) => {
    console.error('🚨 Token refresh error:', err.message);
    if (discordService.hasWebhook()) {
      await discordService.sendEmergencyNotification(`🚨 Token refresh error: ${err.message}. The bot may stop working.`);
    }
  });

  tokenManager.on('tokenDead', async () => {
    console.error('💀 Token completely dead');
    if (discordService.hasWebhook()) {
      await discordService.sendEmergencyNotification('💀 Bot token is dead. Manual intervention required: bun run auth');
    }
  });

  // ===========================================
  // MESSAGE HANDLER
  // ===========================================

  client.on('message', async (channel: string, userstate: ChatUserstate, message: string, self: boolean) => {
    if (self) return;

    const trimmed = message.trim();
    const lower = trimmed.toLowerCase();
    const username = (userstate.username || '').toLowerCase();

    // Track activity of the queens
    if (username === 'mariajosobrasada') {
      mariajoLastSeen = Date.now();
    }
    if (username === 'glorimar97') {
      glorimar97LastSeen = Date.now();
    }

    // --- Command !mismensajes ---
    if (lower === '!mismensajes') {
      const { tier, limit } = getUserTier(userstate);
      const used = getUsedMessages(username);

      if (limit === Infinity) {
        client.say(channel, `@${userstate.username} ${msg('mismensajes_infinito', username)}`);
      } else if (limit === 0) {
        client.say(channel, `@${userstate.username} ${msg('mismensajes_no_sub', username)}`);
      } else if (tier === 'T2') {
        client.say(channel, `@${userstate.username} ${msg('mismensajes_t2', username, { remaining: limit - used })}`);
      } else {
        client.say(channel, `@${userstate.username} ${msg('mismensajes_t1', username, { remaining: limit - used })}`);
      }
      return;
    }

    // --- Command !resumen ---
    if (lower === '!resumen') {
      // Only broadcaster can request the summary
      if (userstate.badges?.broadcaster !== '1') {
        client.say(channel, `@${userstate.username} ${msg('resumen_no_permiso', username)}`);
        return;
      }

      client.say(channel, `@${userstate.username} ${msg('resumen_generando', username)}`);

      try {
        const userLang = getUserLang(username);
        const summary = await streamSummaryManager.generateFinalSummary(userLang);
        client.say(channel, `📊 ${summary}`);
        log(userstate.username || '', '!resumen', summary, { action: 'system' });
      } catch (error) {
        console.error('Error generating summary:', (error as Error).message);
        client.say(channel, `@${userstate.username} ${msg('resumen_error', username)}`);
      }
      return;
    }

    // --- Command !cuentamealgomanolito ---
    if (lower.startsWith('!cuentamealgomanolito')) {
      const now = Date.now();

      if (now - lastBotResponseGlobal < INTERVALS.botCooldown) {
        log(userstate.username || '', '!cuentamealgomanolito', 'COOLDOWN', { action: 'system' });
        return;
      }
      lastBotResponseGlobal = now;

      const userLang = getUserLang(username);
      const response = aiService.getQuickFact(userLang) || aiService.getFallback(userLang);
      log(userstate.username || '', '!cuentamealgomanolito', response, { action: 'fact' });
      client.say(channel, `@${userstate.username} ${response.slice(0, CHAR_LIMITS.response)}`);
      return;
    }

    // --- Command !oyemanolito or mention @manolitozurrapa ---
    const mentionMatch = lower.match(/^@manolitozurrapa\s*(.*)/);
    const isOyeManolito = lower.startsWith('!oyemanolito');
    const isMention = mentionMatch !== null;

    // Detect if it's a search request via mention
    let isMentionSearch = false;
    let searchQuery = '';

    if (isMention && mentionMatch[1]) {
      const mentionArgs = mentionMatch[1].trim();
      const searchMatch = mentionArgs.match(/^¿?\s*(?:me\s+|puedes\s+|podr[ií]as\s+|kan\s+jy\s+)?(busca(?:r(?:me)?|me|s)?|búsca(?:me|s)?|search(?:\s+for)?|encuentra|investiga|soek(?:\s+vir\s+my)?)(?:\s+(?:en\s+)?(?:internet|la\s+web|google|op\s+die\s+web))?\s+(.+?)[\?]?$/i);
      if (searchMatch) {
        isMentionSearch = true;
        searchQuery = searchMatch[2].trim();
      }
    }

    // If it's a search via mention
    if (isMentionSearch && searchQuery) {
      const mentionArgs = mentionMatch![1].trim();
      const detectedLang = detectLanguage(mentionArgs);
      setUserLang(username, detectedLang);

      const cmdLog = `@manolitozurrapa busca ${searchQuery}`;
      await handleSearch(client, channel, userstate, searchQuery, cmdLog);
      return;
    }

    if (isOyeManolito || isMention) {
      const now = Date.now();
      const args = isMention ? mentionMatch![1].trim() : trimmed.slice(12).trim();
      const cmdName = isMention ? '@manolitozurrapa' : '!oyemanolito';
      const cmdLog = args ? `${cmdName} ${args}` : cmdName;
      const { tier, limit } = getUserTier(userstate);
      const used = getUsedMessages(username);

      // Detect message language
      if (args) {
        const detectedLang = detectLanguage(args);
        setUserLang(username, detectedLang);
      }

      const logOpts = { tier: tier as TierName, used, limit, watched: WATCHED_USERS.includes(username) };

      if (limit === 0) {
        log(userstate.username || '', cmdLog, 'NO_SUB', { ...logOpts, action: 'system' });
        client.say(channel, `@${userstate.username} ${msg('oyemanolito_no_sub', username)}`);
        return;
      }

      if (limit !== Infinity && used >= limit) {
        log(userstate.username || '', cmdLog, 'LIMIT_REACHED', { ...logOpts, action: 'system' });
        client.say(channel, `@${userstate.username} ${msg('oyemanolito_limite', username, { limit })}`);
        return;
      }

      if (now - lastBotResponseGlobal < INTERVALS.botCooldown) {
        log(userstate.username || '', cmdLog, 'COOLDOWN', { ...logOpts, action: 'system' });
        client.say(channel, `@${userstate.username} ${msg('oyemanolito_cooldown', username)}`);
        return;
      }

      if (!args) {
        log(userstate.username || '', cmdName, 'NO_ARGS', { ...logOpts, action: 'system' });
        client.say(channel, `@${userstate.username} ${msg('oyemanolito_sin_pregunta', username)}`);
        return;
      }

      lastBotResponseGlobal = now;

      let newUsed = used;
      if (limit !== Infinity) {
        newUsed = incrementUsage(username, getTierNumber(tier), limit);
      }
      const newLogOpts = { tier: tier as TierName, used: newUsed, limit, watched: WATCHED_USERS.includes(username) };

      try {
        const userLang = getUserLang(username);
        const response = (await aiService.ask(args, username, userLang)).slice(0, CHAR_LIMITS.response);
        log(userstate.username || '', cmdLog, response, { ...newLogOpts, action: 'llm' });
        client.say(channel, `@${userstate.username} ${response}`);
      } catch (error) {
        console.error('Bot error:', (error as Error).message);
        log(userstate.username || '', cmdLog, `ERROR: ${(error as Error).message}`, { ...newLogOpts, action: 'system' });
        client.say(channel, `@${userstate.username} ${msg('oyemanolito_error', username)}`);
      }
      return;
    }

    // --- Command !ayudaclip ---
    if (lower === '!ayudaclip') {
      client.say(channel, `@${userstate.username} To create a clip write !clip. I'll ask for duration (15, 30, 45, 60, 90 seconds) and title. Reply for example '30 Epic moment' or just the title for 90s.`);
      return;
    }

    // --- Command !clip ---
    if (!lower.startsWith('!clip')) return;

    const args = trimmed.slice(5).trim().split(/\s+/).filter(Boolean);
    const clipCmd = args.length ? `!clip ${args.join(' ')}` : '!clip';

    if (!hasPermission(userstate)) {
      log(userstate.username || '', clipCmd, 'NO_PERMISSION', { action: 'system' });
      return;
    }

    if (args.length === 0) {
      client.say(channel, `@${userstate.username} Tell me duration in seconds (15, 30, 45, 60, 90) and title. E.g.: '30 Epic moment' or just 'Epic moment' for 90s`);
      return;
    }

    const cooldownRemaining = isOnCooldown();
    if (cooldownRemaining) {
      log(userstate.username || '', clipCmd, 'COOLDOWN', { action: 'system' });
      client.say(channel, `@${userstate.username}, wait ${cooldownRemaining}s to create another clip.`);
      return;
    }

    const { duration, title } = parseClipCommand(args, CONFIG.defaultDuration || 90, CONFIG.minDuration || 15, CONFIG.maxDuration || 90);

    try {
      client.say(channel, `Creating clip...`);
      lastClipTime = Date.now();

      const clip = await twitchApi.createClip(CONFIG.channel);

      await sleep(3000);

      log(userstate.username || '', clipCmd, clip.url, { action: 'clip' });
      client.say(channel, `Clip created: ${clip.url}`);
      console.log(`Clip created by ${userstate.username}: ${clip.url}`);

      // Track clip for summary
      streamSummaryManager.trackClip(userstate.username || 'unknown', clip.url, title || undefined, duration);

      if (discordService.hasWebhook()) {
        try {
          await sleep(5000);
          await discordService.sendClip({
            url: clip.url,
            title: title || `Clip from ${CONFIG.channel}`,
            creator: userstate.username || 'unknown',
            duration: duration,
          });
          console.log('📨 Clip sent to Discord:', clip.url);
        } catch (discordError) {
          console.error('Error sending to Discord:', (discordError as Error).message);
        }
      }
    } catch (error) {
      console.error('Error creating clip:', (error as Error).message);
      log(userstate.username || '', clipCmd, `ERROR: ${(error as Error).message}`, { action: 'system' });
      client.say(channel, `@${userstate.username}, error creating clip: ${(error as Error).message}`);
      lastClipTime = 0;
    }
  });

  // ===========================================
  // WATCH STREAKS
  // ===========================================

  client.on('message', (channel: string, tags: ChatUserstate, _message: string, self: boolean) => {
    if (self) return;

    if (tags['msg-id'] === 'viewermilestone' && tags['msg-param-category'] === 'watch-streak') {
      const username = tags['display-name'] || tags.username || '';
      const streak = parseInt(tags['msg-param-value'] || '0', 10);

      console.log(`🔥 Watch Streak: ${username} - ${streak} streams`);
      memoryManager.updateWatchStreak(username, streak);

      const emote = memoryManager.getEmote('love');
      const responses = [
        `Wow ${username}! ${streak} streams in a row, that's dedication! ${emote}`,
        `Amazing ${username}! ${streak} streams without missing one, legend! ${emote}`,
        `${streak} streams! ${username} that's loyalty right there! ${emote}`,
      ];
      client.say(channel, responses[Math.floor(Math.random() * responses.length)]);
    }
  });

  // ===========================================
  // SUBSCRIPTIONS
  // ===========================================

  client.on('subscription', (channel: string, username: string) => {
    const emote = memoryManager.getEmote('happy');
    const responses = [
      `Wow ${username}! Welcome to the family! ${emote}`,
      `Hey ${username}! You're one of us now! ${emote}`,
      `${username} has subscribed! That's awesome! ${emote}`,
    ];
    client.say(channel, responses[Math.floor(Math.random() * responses.length)]);

    // Track sub for summary
    streamSummaryManager.trackSub(username);
  });

  client.on('resub', (channel: string, username: string, months: number) => {
    const emote = memoryManager.getEmote('love');
    client.say(channel, `${username} has been with us for ${months} months! That's loyalty! ${emote}`);

    // Track resub for summary
    streamSummaryManager.trackResub(username, months);
  });

  // ===========================================
  // GIFTED SUBS
  // ===========================================

  client.on('subgift', (channel: string, username: string, _streakMonths: number, recipient: string) => {
    const gifts = memoryManager.getGifterInfo(username);
    const emote = memoryManager.getEmote('love');

    if (username.toLowerCase() === 'mariajosobrasada') {
      client.say(channel, `The queen ${username} gifts a sub to ${recipient}! 👸 That's our Mariajo! ${emote}`);
    } else if (gifts > 0) {
      client.say(channel, `${username} (${gifts} gifts) gifts a sub to ${recipient}! What a legend! ${emote}`);
    } else {
      client.say(channel, `${username} gifts a sub to ${recipient}! That's generosity! ${emote}`);
    }

    // Track subgift for summary
    streamSummaryManager.trackSubGift(username, recipient);
  });

  client.on('submysterygift', (channel: string, username: string, numbOfSubs: number) => {
    const emote = memoryManager.getEmote('clap');
    if (username.toLowerCase() === 'mariajosobrasada') {
      client.say(channel, `WOW! Queen Mariajo gifts ${numbOfSubs} subs! 👸👸👸 ${emote}`);
    } else {
      client.say(channel, `${username} gifts ${numbOfSubs} subs! What a legend! ${emote}`);
    }

    // Track mystery gift for summary
    streamSummaryManager.trackMysteryGift(username, numbOfSubs);
  });

  // ===========================================
  // RAIDS
  // ===========================================

  client.on('raided', (channel: string, username: string, viewers: number) => {
    const emote = memoryManager.getEmote('happy');

    if (viewers >= 10) {
      client.say(channel, `RAID from ${username} with ${viewers} viewers! Welcome everyone! ${emote} ${emote}`);
    } else {
      client.say(channel, `${username} raids with ${viewers}! Come in and make yourselves comfortable! ${emote}`);
    }

    // Track raid for summary
    streamSummaryManager.trackRaid(username, viewers);
  });

  // ===========================================
  // BITS
  // ===========================================

  client.on('cheer', (channel: string, tags: ChatUserstate) => {
    const username = tags['display-name'] || tags.username || '';
    const bits = parseInt(tags.bits || '0', 10);
    const emote = memoryManager.getEmote('love');

    if (bits >= 100) {
      client.say(channel, `Wow ${username}! ${bits} bits! That's a lot of love! ${emote}`);
    } else {
      client.say(channel, `Thanks for the ${bits} bits ${username}! ${emote}`);
    }

    // Track bits for summary
    streamSummaryManager.trackBits(username, bits);
  });

  // ===========================================
  // CONNECTION
  // ===========================================

  console.log('📖 Twitch context and events loaded');

  client.on('connected', (addr: string, port: number) => {
    console.log(`Bot connected to ${addr}:${port}`);
    console.log(`Channel: ${CONFIG.channel}`);
    console.log(`Username: ${CONFIG.botUsername}`);
    console.log('Listening for commands...');
    setAlertClient(client, CONFIG.channel);
    startComplimentTimer(client, CONFIG.channel);

    // Start periodic summary generation
    streamSummaryManager.startPeriodicSummaries('es');

    tokenManager.startAutoValidation();
  });

  client.on('disconnected', (reason: string) => {
    console.log('Bot disconnected:', reason);
  });

  // Cleanup on exit
  process.on('SIGINT', async () => {
    console.log('Shutting down...');
    streamSummaryManager.stopPeriodicSummaries();
    tokenManager.stopAutoValidation();
    saveUsageData();
    memoryManager.save();
    await client.disconnect();
    process.exit(0);
  });

  // Connect
  await client.connect();
}

main().catch(console.error);
