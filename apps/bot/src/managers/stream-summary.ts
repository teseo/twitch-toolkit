// StreamSummaryManager - Stream event tracking and summary generation
import { createProvider, type LLMProvider, type ProviderName } from '@toolkit/llm';
import type {
  StreamEvent,
  StreamEventType,
  MiniSummary,
  SupportedLanguage,
} from '../types';
import { INTERVALS } from '../config/constants';

interface StreamSummaryConfig {
  apiKey: string;
  provider?: string;
  model?: string;
}

export class StreamSummaryManager {
  private llm: LLMProvider;
  private streamStartedAt: string;
  private events: StreamEvent[] = [];
  private miniSummaries: MiniSummary[] = [];
  private activeUsers: Set<string> = new Set();
  private lastSummaryTime: number;
  private summaryInterval: NodeJS.Timeout | null = null;

  constructor(config: StreamSummaryConfig) {
    this.llm = createProvider((config.provider || 'deepseek') as ProviderName, {
      apiKey: config.apiKey,
      model: config.model,
    });
    this.streamStartedAt = new Date().toISOString();
    this.lastSummaryTime = Date.now();
  }

  /**
   * Tracks a stream event
   */
  trackEvent(
    type: StreamEventType,
    username: string,
    data: Record<string, string | number | undefined> = {}
  ): void {
    const event: StreamEvent = {
      type,
      timestamp: new Date().toISOString(),
      username,
      data,
    };
    this.events.push(event);
    this.activeUsers.add(username.toLowerCase());

    console.log(`📊 Event tracked: ${type} by ${username}`);
  }

  /**
   * Tracks a clip creation
   */
  trackClip(username: string, clipUrl: string, title?: string, duration?: number): void {
    this.trackEvent('clip', username, { clipUrl, title, duration });
  }

  /**
   * Tracks a subscription
   */
  trackSub(username: string, months?: number, tier?: string): void {
    this.trackEvent('sub', username, { months, tier });
  }

  /**
   * Tracks a resubscription
   */
  trackResub(username: string, months: number): void {
    this.trackEvent('resub', username, { months });
  }

  /**
   * Tracks a gifted sub
   */
  trackSubGift(gifter: string, recipient: string): void {
    this.trackEvent('subgift', gifter, { recipient });
  }

  /**
   * Tracks mystery gift subs
   */
  trackMysteryGift(gifter: string, count: number): void {
    this.trackEvent('mysterygift', gifter, { count });
  }

  /**
   * Tracks a raid
   */
  trackRaid(raider: string, viewers: number): void {
    this.trackEvent('raid', raider, { viewers });
  }

  /**
   * Tracks bits
   */
  trackBits(username: string, amount: number): void {
    this.trackEvent('bits', username, { amount });
  }

  /**
   * Tracks a search
   */
  trackSearch(username: string, query: string): void {
    this.trackEvent('search', username, { query });
  }

  /**
   * Tracks command usage
   */
  trackCommand(username: string, command: string): void {
    this.trackEvent('command', username, { command });
  }

  /**
   * Gets events since last summary generation
   */
  private getRecentEvents(): StreamEvent[] {
    const lastSummaryDate = new Date(this.lastSummaryTime).toISOString();
    return this.events.filter((e) => e.timestamp > lastSummaryDate);
  }

  /**
   * Formats events for LLM prompt
   */
  private formatEventsForPrompt(events: StreamEvent[]): string {
    if (events.length === 0) return 'No significant events in this period.';

    const grouped: Record<string, StreamEvent[]> = {};
    for (const event of events) {
      if (!grouped[event.type]) grouped[event.type] = [];
      grouped[event.type].push(event);
    }

    const lines: string[] = [];

    if (grouped.clip) {
      lines.push(`CLIPS (${grouped.clip.length}):`);
      for (const e of grouped.clip) {
        lines.push(`  - ${e.username} created clip: "${e.data.title || 'Untitled'}"`);
      }
    }

    if (grouped.sub || grouped.resub) {
      const subs = [...(grouped.sub || []), ...(grouped.resub || [])];
      lines.push(`SUBSCRIPTIONS (${subs.length}):`);
      for (const e of subs) {
        if (e.type === 'resub') {
          lines.push(`  - ${e.username} (resub ${e.data.months} months)`);
        } else {
          lines.push(`  - ${e.username} (new sub)`);
        }
      }
    }

    if (grouped.subgift || grouped.mysterygift) {
      const gifts = [...(grouped.subgift || []), ...(grouped.mysterygift || [])];
      lines.push(`GIFTED SUBS:`);
      for (const e of gifts) {
        if (e.type === 'mysterygift') {
          lines.push(`  - ${e.username} gifted ${e.data.count} subs`);
        } else {
          lines.push(`  - ${e.username} gifted sub to ${e.data.recipient}`);
        }
      }
    }

    if (grouped.raid) {
      lines.push(`RAIDS (${grouped.raid.length}):`);
      for (const e of grouped.raid) {
        lines.push(`  - ${e.username} with ${e.data.viewers} viewers`);
      }
    }

    if (grouped.bits) {
      const totalBits = grouped.bits.reduce((sum, e) => sum + (Number(e.data.amount) || 0), 0);
      lines.push(`BITS: ${totalBits} bits from ${grouped.bits.length} users`);
    }

    if (grouped.search) {
      lines.push(`SEARCHES (${grouped.search.length}):`);
      const topSearches = grouped.search.slice(0, 5);
      for (const e of topSearches) {
        lines.push(`  - ${e.username}: "${e.data.query}"`);
      }
      if (grouped.search.length > 5) {
        lines.push(`  ... and ${grouped.search.length - 5} more`);
      }
    }

    lines.push(`\nACTIVE USERS: ${this.activeUsers.size}`);

    return lines.join('\n');
  }

  /**
   * Generates a mini-summary for the current period
   */
  async generateMiniSummary(lang: SupportedLanguage = 'es'): Promise<string | null> {
    const recentEvents = this.getRecentEvents();

    if (recentEvents.length === 0) {
      console.log('📊 No new events to summarize');
      return null;
    }

    const periodStart = new Date(this.lastSummaryTime).toISOString();
    const periodEnd = new Date().toISOString();
    const eventsText = this.formatEventsForPrompt(recentEvents);

    const langPrompts: Record<SupportedLanguage, string> = {
      es: 'Generate a VERY BRIEF summary (2-3 sentences) of what happened during this stream period. Use casual, fun Andalusian Spanish tone.',
      en: 'Generate a VERY BRIEF summary (2-3 sentences) of what happened during this stream period. Use casual, fun tone.',
      af: 'Generate a VERY BRIEF summary (2-3 sentences) of what happened during this stream period. Use casual, fun Afrikaans tone.',
    };

    const systemPrompt = `You are an assistant that summarizes Twitch stream events. ${langPrompts[lang]}`;

    try {
      const userPrompt = `PERIOD EVENTS:\n${eventsText}`;
      const summary = await this.llm.complete(userPrompt, systemPrompt);

      if (summary) {
        this.miniSummaries.push({
          periodStart,
          periodEnd,
          summary,
          eventCount: recentEvents.length,
        });

        this.lastSummaryTime = Date.now();
        console.log(`📝 Mini-summary generated (${recentEvents.length} events)`);
      }

      return summary;
    } catch (error) {
      console.error('Error generating mini-summary:', (error as Error).message);
      return null;
    }
  }

  /**
   * Generates the final summary combining all mini-summaries
   */
  async generateFinalSummary(lang: SupportedLanguage = 'es'): Promise<string> {
    // First generate summary for current period if there are events
    const pendingEvents = this.getRecentEvents();
    if (pendingEvents.length > 0) {
      await this.generateMiniSummary(lang);
    }

    if (this.miniSummaries.length === 0) {
      const noDataMsgs: Record<SupportedLanguage, string> = {
        es: 'Nothing to summarize. Stream has been quiet.',
        en: 'Mate, nothing to summarize. Stream\'s been quiet.',
        af: 'Boet, nothing to summarize. Stream has been quiet.',
      };
      return noDataMsgs[lang];
    }

    const streamDuration = this.getStreamDuration();
    const totalEvents = this.events.length;

    const summariesText = this.miniSummaries
      .map((s, i) => `[Period ${i + 1}] ${s.summary}`)
      .join('\n\n');

    const langPrompts: Record<SupportedLanguage, string> = {
      es: `Combine these mini-summaries into ONE final stream summary.
Keep a fun, casual Andalusian Spanish tone. Maximum 400 characters.
Include the highlights and mention important users.`,
      en: `Combine these mini-summaries into ONE final stream summary.
Keep a fun, casual tone. Maximum 400 characters.
Include the highlights and mention important users.`,
      af: `Combine these mini-summaries into ONE final stream summary.
Keep a fun, casual Afrikaans tone. Maximum 400 characters.
Include the highlights and mention important users.`,
    };

    const systemPrompt = langPrompts[lang];

    try {
      const userPrompt = `STREAM DURATION: ${streamDuration}
TOTAL EVENTS: ${totalEvents}
ACTIVE USERS: ${this.activeUsers.size}

MINI-SUMMARIES:
${summariesText}`;

      const response = await this.llm.complete(userPrompt, systemPrompt);
      return response || 'Error generating final summary';
    } catch (error) {
      console.error('Error generating final summary:', (error as Error).message);
      return 'Error generating summary. Please try again.';
    }
  }

  /**
   * Gets stream duration in readable format
   */
  private getStreamDuration(): string {
    const startTime = new Date(this.streamStartedAt).getTime();
    const now = Date.now();
    const diffMs = now - startTime;

    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes} minutes`;
  }

  /**
   * Starts the periodic summary timer
   */
  startPeriodicSummaries(lang: SupportedLanguage = 'es'): void {
    if (this.summaryInterval) return;

    this.summaryInterval = setInterval(async () => {
      console.log('⏰ Generating periodic mini-summary...');
      await this.generateMiniSummary(lang);
    }, INTERVALS.summaryInterval);

    console.log(`📊 Summary timer started (every ${INTERVALS.summaryInterval / 60000} min)`);
  }

  /**
   * Stops the summary timer
   */
  stopPeriodicSummaries(): void {
    if (this.summaryInterval) {
      clearInterval(this.summaryInterval);
      this.summaryInterval = null;
      console.log('📊 Summary timer stopped');
    }
  }

  /**
   * Resets the manager for a new stream
   */
  reset(): void {
    this.stopPeriodicSummaries();
    this.events = [];
    this.miniSummaries = [];
    this.activeUsers = new Set();
    this.streamStartedAt = new Date().toISOString();
    this.lastSummaryTime = Date.now();
    console.log('📊 StreamSummaryManager reset');
  }

  /**
   * Gets current stream statistics
   */
  getStats(): {
    duration: string;
    eventCount: number;
    activeUsers: number;
    miniSummaries: number;
  } {
    return {
      duration: this.getStreamDuration(),
      eventCount: this.events.length,
      activeUsers: this.activeUsers.size,
      miniSummaries: this.miniSummaries.length,
    };
  }
}

export default StreamSummaryManager;
