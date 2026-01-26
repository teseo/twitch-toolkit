#!/usr/bin/env bun
// CLI: Setup YouTube OAuth

import { loadRootEnv } from '@toolkit/shared';
loadRootEnv();

import { runYouTubeAuthFlow } from '@toolkit/api';

async function main() {
  console.log('Setting up YouTube OAuth...\n');

  try {
    await runYouTubeAuthFlow();
    console.log('\n✅ Authentication successful!');
  } catch (error) {
    console.error('❌ Authentication failed:', error);
    process.exit(1);
  }
}

main();
