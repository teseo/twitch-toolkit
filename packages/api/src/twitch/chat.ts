// Twitch chat client wrapper

import tmi from 'tmi.js';

export interface ChatConfig {
  channel: string;
  username: string;
  accessToken: string;
}

export interface ChatMessage {
  username: string;
  displayName: string;
  message: string;
  badges: Record<string, string | undefined>;
  isMod: boolean;
  isVip: boolean;
  isSub: boolean;
  subTier?: string;
  isBroadcaster: boolean;
}

export type MessageHandler = (channel: string, message: ChatMessage) => void | Promise<void>;
export type EventHandler = (channel: string, data: Record<string, unknown>) => void | Promise<void>;

export class TwitchChat {
  private client: tmi.Client;
  private channel: string;
  private messageHandlers: MessageHandler[] = [];
  private eventHandlers: Map<string, EventHandler[]> = new Map();

  constructor(config: ChatConfig) {
    this.channel = config.channel.toLowerCase();

    this.client = new tmi.Client({
      options: { debug: false },
      connection: {
        secure: true,
        reconnect: true,
      },
      identity: {
        username: config.username,
        password: `oauth:${config.accessToken}`,
      },
      channels: [this.channel],
    });

    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    this.client.on('message', (channel, userstate, message, self) => {
      if (self) return;

      const chatMessage: ChatMessage = {
        username: userstate.username || '',
        displayName: userstate['display-name'] || userstate.username || '',
        message,
        badges: userstate.badges || {},
        isMod: userstate.mod || false,
        isVip: !!userstate.badges?.vip,
        isSub: userstate.subscriber || false,
        subTier: userstate.badges?.subscriber,
        isBroadcaster: userstate.badges?.broadcaster === '1',
      };

      for (const handler of this.messageHandlers) {
        try {
          handler(channel, chatMessage);
        } catch (error) {
          console.error('Message handler error:', error);
        }
      }
    });

    // Event forwarding
    const events = [
      'subscription', 'resub', 'subgift', 'submysterygift',
      'raided', 'cheer', 'connected', 'disconnected',
    ] as const;

    for (const event of events) {
      this.client.on(event as 'connected', (...args: unknown[]) => {
        const handlers = this.eventHandlers.get(event) || [];
        for (const handler of handlers) {
          try {
            handler(this.channel, { event, args });
          } catch (error) {
            console.error(`Event handler error (${event}):`, error);
          }
        }
      });
    }
  }

  /**
   * Connect to chat
   */
  async connect(): Promise<void> {
    await this.client.connect();
  }

  /**
   * Disconnect from chat
   */
  async disconnect(): Promise<void> {
    await this.client.disconnect();
  }

  /**
   * Reconnect with new token
   */
  async reconnect(newToken: string): Promise<void> {
    await this.client.disconnect();
    this.client.getOptions().identity!.password = `oauth:${newToken}`;
    await this.client.connect();
  }

  /**
   * Send message to channel
   */
  async say(message: string): Promise<void> {
    await this.client.say(this.channel, message);
  }

  /**
   * Register message handler
   */
  onMessage(handler: MessageHandler): void {
    this.messageHandlers.push(handler);
  }

  /**
   * Register event handler
   */
  onEvent(event: string, handler: EventHandler): void {
    if (!this.eventHandlers.has(event)) {
      this.eventHandlers.set(event, []);
    }
    this.eventHandlers.get(event)!.push(handler);
  }

  /**
   * Get underlying tmi.js client
   */
  getClient(): tmi.Client {
    return this.client;
  }
}
