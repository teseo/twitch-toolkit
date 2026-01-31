// MemoryManager - User memory and context management
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { resolve, dirname } from 'path';
import type {
  UserRole,
  EmoteCategory,
  Community,
  Emotes,
  MemoryData,
  UserMemory,
  WatchStreak,
} from '../types';
import { INTERVALS } from '../config/constants';
import { sanitizeUserInput } from '../utils/helpers';

const BOT_DIR = resolve(import.meta.dir, '../..');
const CONTEXT_PATH = resolve(BOT_DIR, 'context/CHANNEL.md');
const MEMORY_PATH = resolve(BOT_DIR, 'data/memory.json');

export class MemoryManager {
  private memory: MemoryData;
  private context: string = '';
  private community: Community;
  private emotes: Emotes;

  constructor(community: Community, emotes: Emotes) {
    this.community = this.normalizeCommunity(community);
    this.emotes = emotes;
    this.memory = this.loadMemory();
    this.loadContext();
  }

  /**
   * Normalizes community config with sensible defaults
   * Ensures all required properties exist to prevent runtime errors
   */
  private normalizeCommunity(community: Community): Community {
    const defaults: Community = {
      queen: [],
      mods: [],
      vips: [],
      subs: [],
      gifters: {},
      bots: [],
    };
    const c = community ?? {};
    return {
      queen: Array.isArray(c.queen) ? c.queen : defaults.queen,
      mods: Array.isArray(c.mods) ? c.mods : defaults.mods,
      vips: Array.isArray(c.vips) ? c.vips : defaults.vips,
      subs: Array.isArray(c.subs) ? c.subs : defaults.subs,
      gifters: c.gifters && typeof c.gifters === 'object' && !Array.isArray(c.gifters) ? c.gifters : defaults.gifters,
      bots: Array.isArray(c.bots) ? c.bots : defaults.bots,
    };
  }

  /**
   * Loads memory from file
   */
  private loadMemory(): MemoryData {
    try {
      if (!existsSync(MEMORY_PATH)) {
        const dir = dirname(MEMORY_PATH);
        if (!existsSync(dir)) {
          mkdirSync(dir, { recursive: true });
        }
        const initial: MemoryData = {
          users: {},
          watchStreaks: {},
          stats: {
            totalSearches: 0,
            totalInteractions: 0,
            botStartedAt: new Date().toISOString(),
          },
        };
        writeFileSync(MEMORY_PATH, JSON.stringify(initial, null, 2));
        return initial;
      }
      const loaded = JSON.parse(readFileSync(MEMORY_PATH, 'utf8'));
      // Migrate old structure if watchStreaks is missing
      if (!loaded.watchStreaks) {
        loaded.watchStreaks = {};
      }
      if (!loaded.stats) {
        loaded.stats = { totalSearches: 0, totalInteractions: 0, botStartedAt: null };
      }
      if (loaded.stats.totalSearches === undefined) {
        loaded.stats.totalSearches = 0;
      }
      return loaded;
    } catch (err) {
      console.error('Error loading memory:', err);
      return {
        users: {},
        watchStreaks: {},
        stats: { totalSearches: 0, totalInteractions: 0, botStartedAt: null },
      };
    }
  }

  /**
   * Saves memory to file
   */
  save(): void {
    try {
      const dir = dirname(MEMORY_PATH);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      writeFileSync(MEMORY_PATH, JSON.stringify(this.memory, null, 2));
    } catch (err) {
      console.error('Error saving memory:', err);
    }
  }

  /**
   * Loads channel context
   */
  loadContext(): string {
    try {
      // Try custom first, then example
      const customPath = CONTEXT_PATH;
      const examplePath = resolve(BOT_DIR, 'context/CHANNEL.example.md');
      const path = existsSync(customPath) ? customPath : examplePath;

      if (existsSync(path)) {
        this.context = readFileSync(path, 'utf8');
      }
      return this.context;
    } catch (err) {
      console.error('Error loading CHANNEL.md:', err);
      return '';
    }
  }

  /**
   * Gets current context
   */
  getContext(): string {
    return this.context;
  }

  /**
   * Detects user role
   */
  detectRole(username: string): UserRole {
    const user = username.toLowerCase();
    if (this.community.bots.includes(user)) return 'BOT 🤖';
    if (this.community.queen.includes(user)) return 'QUEEN 👸';
    if (this.community.mods.includes(user)) return 'MOD 🛡️';
    if (this.community.vips.includes(user)) return 'VIP 👑';
    if (this.community.subs.includes(user)) return 'SUB ⭐';
    return 'viewer';
  }

  /**
   * Gets gifter info
   */
  getGifterInfo(username: string): number {
    const user = username.toLowerCase();
    return this.community.gifters[user] || 0;
  }

  /**
   * Gets a random emote from a category
   */
  getEmote(category: EmoteCategory = 'happy'): string {
    const emoteList = this.emotes[category] || this.emotes.happy;
    if (!emoteList || emoteList.length === 0) return '';
    return emoteList[Math.floor(Math.random() * emoteList.length)];
  }

  /**
   * Gets user memory
   */
  getMemory(username: string): UserMemory | null {
    const user = username.toLowerCase();
    return this.memory.users[user] || null;
  }

  /**
   * Updates user memory
   */
  updateMemory(username: string, topic: string): void {
    const user = username.toLowerCase();
    // Sanitize topic before storing to prevent persistent injection
    const sanitizedTopic = sanitizeUserInput(topic, 100);

    if (!this.memory.users[user]) {
      this.memory.users[user] = {
        lastTopics: [],
        lastInteraction: null,
        interactionCount: 0,
      };
    }
    this.memory.users[user].lastTopics = [
      sanitizedTopic,
      ...this.memory.users[user].lastTopics,
    ].slice(0, 3);
    this.memory.users[user].lastInteraction = new Date().toISOString();
    this.memory.users[user].interactionCount++;
    this.memory.stats.totalInteractions++;
    this.save();
    console.log('🧠 Memory updated:', username, sanitizedTopic);
  }

  /**
   * Gets user watch streak
   */
  getWatchStreak(username: string): WatchStreak | null {
    const user = username.toLowerCase();
    return this.memory.watchStreaks[user] || null;
  }

  /**
   * Updates user watch streak
   */
  updateWatchStreak(username: string, streak: number): void {
    const user = username.toLowerCase();
    const current = this.memory.watchStreaks[user];
    this.memory.watchStreaks[user] = {
      streak,
      lastSeen: new Date().toISOString(),
      maxStreak: Math.max(streak, current?.maxStreak || 0),
    };
    this.save();
    console.log('🔥 Watch Streak saved:', username, streak);
  }

  /**
   * Increments search counter
   */
  incrementSearches(): void {
    this.memory.stats.totalSearches++;
    this.save();
  }

  /**
   * Cleans old memories (>30 min)
   */
  cleanOldMemories(): number {
    const now = Date.now();
    let cleaned = 0;

    for (const user in this.memory.users) {
      const lastInteraction = this.memory.users[user].lastInteraction;
      if (lastInteraction && now - new Date(lastInteraction).getTime() > INTERVALS.memoryCleanup) {
        delete this.memory.users[user];
        cleaned++;
      }
    }

    if (cleaned > 0) {
      this.save();
      console.log('🧹 Memories cleaned:', cleaned);
    }

    return cleaned;
  }

  /**
   * Gets statistics
   */
  getStats(): typeof this.memory.stats {
    return this.memory.stats;
  }

  /**
   * Gets configured community
   */
  getCommunity(): Community {
    return this.community;
  }

  /**
   * Gets configured emotes
   */
  getEmotes(): Emotes {
    return this.emotes;
  }
}

export default MemoryManager;
