#!/usr/bin/env bun
// CLI: Classify speech vs music segments in transcript

import { loadRootEnv } from '@toolkit/shared';
loadRootEnv();

import { existsSync } from 'fs';
import { parseArgs } from 'util';
import { readTranscript } from '../services/transcriber';
import {
  classifyTranscript,
  calculateLyricsStats,
  extractSongs,
  saveSongLog,
  saveSegments,
  identifySongTitles,
} from '../services/lyrics-detector';
import { getLocalVideoInfo } from '../services/local-video';
import { formatTime } from '@toolkit/shared';
import type { ProviderName } from '@toolkit/llm';

function findAudioFile(videoId: string, dir = 'data/audio'): string | null {
  const extensions = ['m4a', 'webm', 'opus', 'mp3'];
  for (const ext of extensions) {
    const path = `${dir}/${videoId}.${ext}`;
    if (existsSync(path)) return path;
  }
  // Try with -16k suffix (downsampled version)
  const baseId = videoId.replace(/-16k.*$/, '');
  for (const ext of extensions) {
    const path = `${dir}/${baseId}.${ext}`;
    if (existsSync(path)) return path;
  }
  return null;
}

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    id: { type: 'string', short: 'i' },
    local: { type: 'string', short: 'l' },
    provider: { type: 'string', short: 'p', default: 'deepseek' },
    'chunk-seconds': { type: 'string', default: '30' },
    'skip-minutes': { type: 'string', default: '0' },
    'identify-songs': { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    limit: { type: 'string', default: '0' },
    'volume-threshold': { type: 'string', default: '-28' },
    'skip-volume-check': { type: 'boolean', default: false },
    verbose: { type: 'boolean', short: 'v', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(`
Usage: bun run detect-speech <videoId>
       bun run detect-speech --id <videoId>
       bun run detect-speech --local <path>

Options:
  --id, -i <videoId>       Video ID (use this for IDs starting with -)
  --local, -l <path>       Local audio/video file
  --provider, -p <name>    LLM provider (default: deepseek)
  --chunk-seconds <n>      Chunk size in seconds (default: 30)
  --skip-minutes <n>       Skip first N minutes (default: 0)
  --identify-songs         Use Genius to identify song titles
  --dry-run                Show lyrics text without calling Genius
  --limit <n>              Limit songs to identify (default: all)
  --volume-threshold <dB>  Skip segments below this volume (default: -28)
  --skip-volume-check      Disable volume filtering
  --verbose, -v            Show progress for each chunk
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
  } else if (values.id) {
    videoId = values.id;
    console.log(`Processing YouTube video: ${videoId}`);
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
  const skipMinutes = parseInt(values['skip-minutes'] || '0', 10);
  if (skipMinutes > 0) {
    console.log(`Skipping first ${skipMinutes} minutes\n`);
  }

  const segments = await classifyTranscript(transcript.wordTimings, {
    provider: (values.provider || 'deepseek') as ProviderName,
    chunkSeconds: parseInt(values['chunk-seconds'] || '30', 10),
    skipSeconds: skipMinutes * 60,
    verbose: values.verbose,
  });

  // Calculate stats
  const stats = calculateLyricsStats(segments);

  // Extract songs
  let songs = extractSongs(segments);

  // Identify song titles with Genius if enabled
  if (values['identify-songs']) {
    const dryRun = values['dry-run'];
    const limit = parseInt(values.limit || '0', 10);

    if (!dryRun && !process.env.GENIUS_API_KEY) {
      console.error('Error: GENIUS_API_KEY required for --identify-songs');
      process.exit(1);
    }

    // Find audio file for volume checking
    const audioPath = values['skip-volume-check'] ? undefined : findAudioFile(videoId);
    const volumeThreshold = parseFloat(values['volume-threshold'] || '-28');

    if (audioPath && !dryRun) {
      console.log(`\nUsing audio file for volume filtering: ${audioPath}`);
      console.log(`Volume threshold: ${volumeThreshold} dB`);
    }

    console.log(`\n${dryRun ? 'Dry run - showing lyrics text:' : 'Identifying song titles with Genius...'}`);
    songs = await identifySongTitles(songs, transcript.wordTimings, segments, {
      verbose: values.verbose,
      dryRun,
      limit: limit > 0 ? limit : undefined,
      audioPath: audioPath || undefined,
      volumeThreshold,
    });
  }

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
