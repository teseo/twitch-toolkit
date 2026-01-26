// YouTube OAuth authentication

import { google, Auth } from 'googleapis';
import { createServer } from 'http';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { dirname } from 'path';

type OAuth2Client = Auth.OAuth2Client;

const SCOPES = [
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.force-ssl',  // For updating video metadata
];
const DEFAULT_CONFIG_DIR = 'config';
const SECRETS_FILE = 'client_secrets.json';
const TOKENS_FILE = 'tokens.json';

export interface YouTubeAuthOptions {
  configDir?: string;
  port?: number;
}

interface ClientSecrets {
  installed: {
    client_id: string;
    client_secret: string;
    redirect_uris: string[];
  };
}

interface StoredTokens {
  access_token: string;
  refresh_token: string;
  scope: string;
  token_type: string;
  expiry_date: number;
}

/**
 * Get OAuth client with existing tokens
 */
export async function getYouTubeAuthClient(options: YouTubeAuthOptions = {}): Promise<OAuth2Client> {
  const configDir = options.configDir || DEFAULT_CONFIG_DIR;
  const secretsPath = `${configDir}/${SECRETS_FILE}`;
  const tokensPath = `${configDir}/${TOKENS_FILE}`;

  if (!existsSync(secretsPath)) {
    throw new Error(`Client secrets not found: ${secretsPath}`);
  }

  if (!existsSync(tokensPath)) {
    throw new Error(`Tokens not found. Run auth flow first: ${tokensPath}`);
  }

  const secrets = JSON.parse(readFileSync(secretsPath, 'utf-8')) as ClientSecrets;
  const tokens = JSON.parse(readFileSync(tokensPath, 'utf-8')) as StoredTokens;

  const oauth2Client = new google.auth.OAuth2(
    secrets.installed.client_id,
    secrets.installed.client_secret,
    secrets.installed.redirect_uris[0]
  );

  oauth2Client.setCredentials(tokens);
  return oauth2Client;
}

/**
 * Run interactive OAuth flow
 */
export async function runYouTubeAuthFlow(options: YouTubeAuthOptions = {}): Promise<OAuth2Client> {
  const configDir = options.configDir || DEFAULT_CONFIG_DIR;
  const port = options.port || 3000;
  const secretsPath = `${configDir}/${SECRETS_FILE}`;
  const tokensPath = `${configDir}/${TOKENS_FILE}`;

  if (!existsSync(secretsPath)) {
    throw new Error(`Client secrets not found: ${secretsPath}`);
  }

  const secrets = JSON.parse(readFileSync(secretsPath, 'utf-8')) as ClientSecrets;
  const redirectUri = `http://localhost:${port}`;

  const oauth2Client = new google.auth.OAuth2(
    secrets.installed.client_id,
    secrets.installed.client_secret,
    redirectUri
  );

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    prompt: 'consent',
  });

  console.log('Opening browser for authentication...');
  console.log(`If it doesn't open, visit: ${authUrl}`);

  // Open browser
  const open = await import('open').then(m => m.default).catch(() => null);
  if (open) {
    await open(authUrl);
  }

  // Wait for callback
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
  const { tokens } = await oauth2Client.getToken(code);
  oauth2Client.setCredentials(tokens);

  // Save tokens
  const dir = dirname(tokensPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(tokensPath, JSON.stringify(tokens, null, 2));
  console.log(`Tokens saved to ${tokensPath}`);

  return oauth2Client;
}
