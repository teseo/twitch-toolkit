// Twitch OAuth token management

import { existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync } from 'fs';
import { dirname } from 'path';
import { EventEmitter } from 'events';
import type { TwitchConfig, TwitchTokens } from '../types';

const DEFAULT_TOKENS_PATH = 'data/tokens.json';
const VALIDATION_INTERVAL = 30 * 60 * 1000; // 30 minutes
const REFRESH_THRESHOLD = 60 * 60 * 1000; // 1 hour before expiry

export interface TwitchTokenManagerOptions {
  config: TwitchConfig;
  tokensPath?: string;
}

export class TwitchTokenManager extends EventEmitter {
  private config: TwitchConfig;
  private tokensPath: string;
  private tokens: TwitchTokens | null = null;
  private validationTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: TwitchTokenManagerOptions) {
    super();
    this.config = options.config;
    this.tokensPath = options.tokensPath || DEFAULT_TOKENS_PATH;
  }

  /**
   * Load tokens from file or config
   */
  async load(): Promise<TwitchTokens | null> {
    // Try file first
    if (existsSync(this.tokensPath)) {
      try {
        const data = JSON.parse(readFileSync(this.tokensPath, 'utf-8'));
        this.tokens = {
          accessToken: data.accessToken || data.access_token,
          refreshToken: data.refreshToken || data.refresh_token,
          expiresAt: data.expiresAt,
        };
        return this.tokens;
      } catch {
        // Fall through to config
      }
    }

    // Use config tokens
    if (this.config.accessToken && this.config.refreshToken) {
      this.tokens = {
        accessToken: this.config.accessToken,
        refreshToken: this.config.refreshToken,
      };
      return this.tokens;
    }

    return null;
  }

  /**
   * Save tokens to file
   */
  save(): void {
    if (!this.tokens) return;

    const dir = dirname(this.tokensPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    writeFileSync(this.tokensPath, JSON.stringify(this.tokens, null, 2));
    chmodSync(this.tokensPath, 0o600);
  }

  /**
   * Validate current token
   */
  async validate(): Promise<boolean> {
    if (!this.tokens?.accessToken) return false;

    try {
      const response = await fetch('https://id.twitch.tv/oauth2/validate', {
        headers: { Authorization: `OAuth ${this.tokens.accessToken}` },
      });

      if (!response.ok) {
        if (response.status === 401) {
          return await this.refresh();
        }
        return false;
      }

      const data = await response.json() as { expires_in: number };
      this.tokens.expiresAt = Date.now() + data.expires_in * 1000;

      // Proactive refresh if expiring soon
      if (data.expires_in * 1000 < REFRESH_THRESHOLD) {
        await this.refresh();
      }

      return true;
    } catch {
      return false;
    }
  }

  /**
   * Refresh token
   */
  async refresh(): Promise<boolean> {
    if (!this.tokens?.refreshToken) {
      this.emit('authRequired');
      return false;
    }

    try {
      const response = await fetch('https://id.twitch.tv/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: this.tokens.refreshToken,
          client_id: this.config.clientId,
          client_secret: this.config.clientSecret,
        }),
      });

      if (!response.ok) {
        this.emit('refreshFailed', new Error(`Refresh failed: ${response.status}`));
        return false;
      }

      const data = await response.json() as {
        access_token: string;
        refresh_token: string;
        expires_in: number;
      };

      this.tokens = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: Date.now() + data.expires_in * 1000,
      };

      this.save();
      this.emit('tokenRefreshed', this.tokens);
      return true;
    } catch (error) {
      this.emit('refreshFailed', error);
      return false;
    }
  }

  /**
   * Start periodic validation
   */
  startAutoValidation(): void {
    if (this.validationTimer) return;

    this.validationTimer = setInterval(async () => {
      const valid = await this.validate();
      if (!valid) {
        this.emit('authRequired');
      }
    }, VALIDATION_INTERVAL);
  }

  /**
   * Stop periodic validation
   */
  stopAutoValidation(): void {
    if (this.validationTimer) {
      clearInterval(this.validationTimer);
      this.validationTimer = null;
    }
  }

  /**
   * Get current access token
   */
  getAccessToken(): string | null {
    return this.tokens?.accessToken || null;
  }

  /**
   * Get current tokens
   */
  getTokens(): TwitchTokens | null {
    return this.tokens;
  }
}

/**
 * Run interactive Twitch auth flow
 */
export async function runTwitchAuthFlow(
  config: TwitchConfig,
  options: { port?: number; tokensPath?: string } = {}
): Promise<TwitchTokens> {
  const port = options.port || 3000;
  const tokensPath = options.tokensPath || DEFAULT_TOKENS_PATH;

  const scopes = [
    'chat:read',
    'chat:edit',
    'clips:edit',
    'channel:read:subscriptions',
    'moderator:read:followers',
  ];

  const authUrl = `https://id.twitch.tv/oauth2/authorize?` +
    `client_id=${config.clientId}&` +
    `redirect_uri=http://localhost:${port}&` +
    `response_type=code&` +
    `scope=${scopes.join('+')}`;

  console.log('Opening browser for Twitch authentication...');
  console.log(`If it doesn't open, visit: ${authUrl}`);

  const open = await import('open').then(m => m.default).catch(() => null);
  if (open) {
    await open(authUrl);
  }

  // Wait for callback
  const { createServer } = await import('http');
  const code = await new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      server.close();
      reject(new Error('Authentication timeout (5 minutes)'));
    }, 5 * 60 * 1000);

    const server = createServer((req, res) => {
      const url = new URL(req.url || '', `http://localhost:${port}`);
      const authCode = url.searchParams.get('code');

      if (authCode) {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<h1>Authentication successful!</h1><p>You can close this window.</p>');
        clearTimeout(timeout);
        server.close();
        resolve(authCode);
      } else {
        res.writeHead(400);
        res.end('Missing code parameter');
      }
    }).listen(port);
  });

  // Exchange code for tokens
  const response = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: `http://localhost:${port}`,
    }),
  });

  if (!response.ok) {
    throw new Error(`Token exchange failed: ${response.status}`);
  }

  const data = await response.json() as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };

  const tokens: TwitchTokens = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };

  // Save tokens
  const dir = dirname(tokensPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(tokensPath, JSON.stringify(tokens, null, 2));
  chmodSync(tokensPath, 0o600);

  console.log(`Tokens saved to ${tokensPath}`);
  return tokens;
}
