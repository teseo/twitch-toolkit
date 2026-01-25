// Twitch API wrapper

import type { TwitchClip } from '../types';

const TWITCH_API_BASE = 'https://api.twitch.tv/helix';

export interface TwitchApiOptions {
  clientId: string;
  accessToken: string;
}

export class TwitchApi {
  private clientId: string;
  private accessToken: string;
  private broadcasterIdCache: Map<string, string> = new Map();

  constructor(options: TwitchApiOptions) {
    this.clientId = options.clientId;
    this.accessToken = options.accessToken;
  }

  /**
   * Update access token (after refresh)
   */
  setAccessToken(token: string): void {
    this.accessToken = token;
  }

  /**
   * Make authenticated API request
   */
  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(`${TWITCH_API_BASE}${endpoint}`, {
      ...options,
      headers: {
        'Client-ID': this.clientId,
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      throw new Error(`Twitch API error: ${response.status} ${response.statusText}`);
    }

    return response.json() as Promise<T>;
  }

  /**
   * Get broadcaster ID for a channel
   */
  async getBroadcasterId(channel: string): Promise<string> {
    const cached = this.broadcasterIdCache.get(channel);
    if (cached) return cached;

    const data = await this.request<{ data: Array<{ id: string }> }>(
      `/users?login=${channel}`
    );

    if (!data.data?.[0]?.id) {
      throw new Error(`Channel not found: ${channel}`);
    }

    const id = data.data[0].id;
    this.broadcasterIdCache.set(channel, id);
    return id;
  }

  /**
   * Create a clip
   */
  async createClip(channel: string): Promise<TwitchClip> {
    const broadcasterId = await this.getBroadcasterId(channel);

    const data = await this.request<{ data: Array<{ id: string; edit_url: string }> }>(
      `/clips?broadcaster_id=${broadcasterId}`,
      { method: 'POST' }
    );

    if (!data.data?.[0]) {
      throw new Error('Failed to create clip');
    }

    const clip = data.data[0];
    return {
      id: clip.id,
      url: `https://clips.twitch.tv/${clip.id}`,
      editUrl: clip.edit_url,
    };
  }

  /**
   * Get stream info
   */
  async getStreamInfo(channel: string): Promise<{
    isLive: boolean;
    title?: string;
    game?: string;
    viewers?: number;
  }> {
    const broadcasterId = await this.getBroadcasterId(channel);

    const data = await this.request<{
      data: Array<{
        title: string;
        game_name: string;
        viewer_count: number;
      }>;
    }>(`/streams?user_id=${broadcasterId}`);

    if (!data.data?.[0]) {
      return { isLive: false };
    }

    const stream = data.data[0];
    return {
      isLive: true,
      title: stream.title,
      game: stream.game_name,
      viewers: stream.viewer_count,
    };
  }

  /**
   * Get channel info
   */
  async getChannelInfo(channel: string): Promise<{
    displayName: string;
    description: string;
    profileImageUrl: string;
  }> {
    const data = await this.request<{
      data: Array<{
        display_name: string;
        description: string;
        profile_image_url: string;
      }>;
    }>(`/users?login=${channel}`);

    if (!data.data?.[0]) {
      throw new Error(`Channel not found: ${channel}`);
    }

    const user = data.data[0];
    return {
      displayName: user.display_name,
      description: user.description,
      profileImageUrl: user.profile_image_url,
    };
  }
}
