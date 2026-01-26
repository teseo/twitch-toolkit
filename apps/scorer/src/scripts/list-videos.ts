#!/usr/bin/env bun
// CLI: List YouTube videos

import { loadRootEnv } from '@toolkit/shared';
loadRootEnv();

import { parseArgs } from 'util';
import { getYouTubeAuthClient, listYouTubeVideos } from '@toolkit/api';

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    last: { type: 'string', default: '10' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(`
Usage: bun run list-videos [options]

Options:
  --last <n>    Number of videos to list (default: 10)
  --help, -h    Show this help
`);
  process.exit(0);
}

async function main() {
  try {
    const auth = await getYouTubeAuthClient();
    const videos = await listYouTubeVideos(auth, {
      maxResults: parseInt(values.last || '10', 10),
    });

    console.log(`\nYour latest videos:\n`);

    for (const video of videos) {
      console.log(`  ${video.id}`);
      console.log(`    Title: ${video.title}`);
      console.log(`    Duration: ${video.duration}`);
      console.log(`    Published: ${video.publishedAt}\n`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('Tokens not found')) {
      console.error('Error: Not authenticated. Run setup-auth first.');
      process.exit(1);
    }
    throw error;
  }
}

main().catch(console.error);
