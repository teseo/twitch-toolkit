#!/usr/bin/env bun
// CLI: Detect lyrics/speech segments in transcript

import { parseArgs } from 'util';
import { readTranscript } from '../services/transcriber';
import {
  classifyTranscript,
  calculateLyricsStats,
  extractSongs,
  saveSongLog,
  saveSegments,
} from '../services/lyrics-detector';
import { getLocalVideoInfo } from '../services/local-video';
import { formatTime } from '@toolkit/shared';
import type { ProviderName } from '@toolkit/llm';

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    local: { type: 'string', short: 'l' },
    provider: { type: 'string', short: 'p', default: 'ollama' },
    'chunk-seconds': { type: 'string', default: '30' },
    help: { type: 'boolean', short: 'h', default: false },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(`
Usage: bun run detect-lyrics <videoId>
       bun run detect-lyrics --local <path>

Options:
  --local, -l <path>       Local audio/video file
  --provider, -p <name>    LLM provider (default: ollama)
  --chunk-seconds <n>      Chunk size in seconds (default: 30)
  --help, -h               Show this help
`);
  process.exit(0);
}

async function main() {
  let videoId: string;

  if (values.local) {
    const info = getLocalVideoInfo(values.local);
    videoId = info.id;
    console.log(`Processing: ${info.filename}`);
  } else if (positionals[0]) {
    videoId = positionals[0];
    console.log(`Processing YouTube video: ${videoId}`);
  } else {
    console.error('Error: Provide a video ID or use --local <path>');
    process.exit(1);
  }

  // Read transcript
  const transcript = readTranscript(videoId);
  if (!transcript) {
    console.error('Error: Transcript not found. Run transcribe first.');
    process.exit(1);
  }

  console.log(`Transcript: ${transcript.wordTimings.length} words\n`);

  // Classify segments
  const segments = await classifyTranscript(transcript.wordTimings, {
    provider: (values.provider || 'ollama') as ProviderName,
    chunkSeconds: parseInt(values['chunk-seconds'] || '30', 10),
  });

  // Calculate stats
  const stats = calculateLyricsStats(segments);

  // Extract songs
  const songs = extractSongs(segments);

  // Save results
  saveSegments(videoId, segments);
  saveSongLog(videoId, songs, stats);

  // Print results
  console.log(`\nClassification Results:`);
  console.log(`  Total segments: ${stats.totalChunks}`);
  console.log(`  Speech: ${stats.speechChunks} (${((1 - stats.lyricsRatio) * 100).toFixed(1)}%)`);
  console.log(`  Lyrics: ${stats.lyricsChunks} (${(stats.lyricsRatio * 100).toFixed(1)}%)`);

  if (songs.length > 0) {
    console.log(`\nDetected songs:`);
    for (const song of songs) {
      const title = song.title ? ` - ${song.title}` : '';
      console.log(`  [${song.start} - ${song.end}]${title} (${song.confidence})`);
    }
  }

  // Warnings
  if (stats.lyricsRatio < 0.3) {
    console.log(`\n⚠️  Low lyrics ratio (<30%). This content is mostly speech.`);
  } else if (stats.lyricsRatio > 0.95) {
    console.log(`\n⚠️  High lyrics ratio (>95%). Check if classification is correct.`);
  }
}

main().catch(console.error);
