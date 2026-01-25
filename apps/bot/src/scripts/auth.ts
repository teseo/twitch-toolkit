#!/usr/bin/env bun
// Twitch OAuth setup

// Load .env from monorepo root
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';

const envPath = resolve(import.meta.dir, '../../../../.env');
if (existsSync(envPath)) {
  const envContent = readFileSync(envPath, 'utf-8');
  for (const line of envContent.split('\n')) {
    const match = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2];
    }
  }
}

import { runTwitchAuthFlow, type TwitchConfig } from '@toolkit/api';

const config: TwitchConfig = {
  clientId: process.env.TWITCH_CLIENT_ID || '',
  clientSecret: process.env.TWITCH_CLIENT_SECRET || '',
  channel: process.env.TWITCH_CHANNEL || '',
  botUsername: process.env.TWITCH_BOT_USERNAME || 'bot',
};

if (!config.clientId || !config.clientSecret) {
  console.error('Error: Missing TWITCH_CLIENT_ID or TWITCH_CLIENT_SECRET');
  console.error('Ensure .env exists at monorepo root with TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET');
  process.exit(1);
}

async function main() {
  console.log('Setting up Twitch OAuth...\n');
  console.log(`Client ID: ${config.clientId.slice(0, 8)}...`);
  console.log(`Channel: ${config.channel}`);
  console.log(`Bot: ${config.botUsername}\n`);

  try {
    await runTwitchAuthFlow(config);
    console.log('\n✅ Authentication successful!');
    console.log('Tokens saved to data/tokens.json');
  } catch (error) {
    console.error('❌ Authentication failed:', error);
    process.exit(1);
  }
}

main();
