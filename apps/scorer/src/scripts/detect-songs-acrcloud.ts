#!/usr/bin/env bun
// CLI: Detect songs in audio using ACRCloud + calculate gaps for Whisper

import { loadRootEnv } from '@toolkit/shared';
loadRootEnv();

import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { parseArgs } from 'util';
import { basename, join } from 'path';
import {
  detectSongs,
  calculateGaps,
  getAudioDuration,
  getTotalMusicDuration,
  type ACRCloudConfig,
  type DetectedSong,
  type SongGap,
} from '../services/acrcloud';

const OUTPUT_DIR = 'data/song-detection';

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    audio: { type: 'string', short: 'a' },
    'scan-interval': { type: 'string', default: '30' },
    'skip-minutes': { type: 'string', default: '10' },
    'volume-threshold': { type: 'string', default: '-20' },
    'min-gap': { type: 'string', default: '30' },
    'gap-padding': { type: 'string', default: '5' },
    output: { type: 'string', short: 'o' },
    json: { type: 'boolean', default: false },
    verbose: { type: 'boolean', short: 'v', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(`
Usage: bun run detect-songs-acrcloud --audio <audio-file>

Detects songs using ACRCloud music recognition API.
Returns songs with timestamps + gaps (non-music segments) for Whisper.

Options:
  --audio, -a <path>       Audio file to analyze
  --scan-interval <secs>   Seconds between ACRCloud samples (default: 30)
  --skip-minutes <mins>    Skip first N minutes (intro music) (default: 10)
  --volume-threshold <dB>  Min volume to query ACRCloud (default: -20)
                           Lower = quieter. Background music is usually < -25dB
  --min-gap <secs>         Minimum gap duration to report (default: 30)
  --gap-padding <secs>     Padding around songs in seconds (default: 5)
  --output, -o <path>      Save results to JSON file
  --json                   Output JSON to stdout
  --verbose, -v            Show detailed progress
  --help, -h               Show this help

Environment:
  ACRCLOUD_ACCESS_KEY      ACRCloud access key (required)
  ACRCLOUD_SECRET_KEY      ACRCloud secret key (required)
  ACRCLOUD_HOST            ACRCloud host (default: identify-eu-west-1.acrcloud.com)

Example:
  bun run detect-songs-acrcloud --audio stream.mp3 --json
  bun run detect-songs-acrcloud --audio stream.mp3 --output results.json
`);
  process.exit(0);
}

interface DetectionResult {
  audioFile: string;
  duration: number;
  songs: DetectedSong[];
  gaps: SongGap[];
  stats: {
    totalSongs: number;
    totalSongDuration: number;
    totalGaps: number;
    totalGapDuration: number;
    apiCalls: number;
  };
}

async function main() {
  const audioPath = values.audio || positionals[0];

  if (!audioPath) {
    console.error('Error: Provide --audio <file>');
    process.exit(1);
  }

  if (!existsSync(audioPath)) {
    console.error(`Error: File not found: ${audioPath}`);
    process.exit(1);
  }

  // Check ACRCloud credentials
  const accessKey = process.env.ACRCLOUD_ACCESS_KEY;
  const secretKey = process.env.ACRCLOUD_SECRET_KEY;

  if (!accessKey || !secretKey) {
    console.error('Error: ACRCLOUD_ACCESS_KEY and ACRCLOUD_SECRET_KEY required');
    console.error('Set in .env or environment');
    process.exit(1);
  }

  const config: ACRCloudConfig = {
    accessKey,
    secretKey,
    host: process.env.ACRCLOUD_HOST,
  };

  const scanInterval = parseInt(values['scan-interval'] || '30', 10);
  const skipMinutes = parseInt(values['skip-minutes'] || '10', 10);
  const volumeThreshold = parseFloat(values['volume-threshold'] || '-20');
  const minGap = parseInt(values['min-gap'] || '30', 10);
  const gapPadding = parseInt(values['gap-padding'] || '5', 10);

  const audioName = basename(audioPath).replace(/\.[^.]+$/, '');

  if (!values.json) {
    console.log(`\n🎵 ACRCloud Song Detection`);
    console.log(`   Audio: ${audioPath}`);
    console.log(`   Scan interval: ${scanInterval}s`);
    console.log(`   Skip first: ${skipMinutes} min`);
    console.log(`   Volume threshold: ${volumeThreshold} dB`);
    console.log(`   Min gap: ${minGap}s\n`);
  }

  // Get audio duration
  const duration = await getAudioDuration(audioPath);
  const totalScans = Math.ceil(duration / scanInterval);

  if (!values.json) {
    console.log(`[1/3] Audio duration: ${formatTime(duration)} (${totalScans} samples)`);
  }

  // Detect songs
  if (!values.json) {
    console.log(`\n[2/3] Scanning with ACRCloud...`);
  }

  const songs = await detectSongs(audioPath, config, {
    scanInterval,
    skipSeconds: skipMinutes * 60,
    volumeThreshold,
    verbose: values.verbose,
  });

  // Calculate gaps
  if (!values.json) {
    console.log(`\n[3/3] Calculating gaps...`);
  }

  const gaps = calculateGaps(songs, duration, {
    minGapDuration: minGap,
    padding: gapPadding,
  });

  // Calculate stats (using merged segments to avoid overlap counting)
  const totalSongDuration = getTotalMusicDuration(songs);
  const totalGapDuration = gaps.reduce((acc, g) => acc + g.duration, 0);

  const result: DetectionResult = {
    audioFile: audioPath,
    duration,
    songs,
    gaps,
    stats: {
      totalSongs: songs.length,
      totalSongDuration: Math.round(totalSongDuration),
      totalGaps: gaps.length,
      totalGapDuration: Math.round(totalGapDuration),
      apiCalls: totalScans,
    },
  };

  // Output
  if (values.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    // Summary
    console.log(`\n${'═'.repeat(60)}`);
    console.log(`Songs Detected: ${songs.length}`);
    console.log(`${'═'.repeat(60)}`);

    for (const song of songs) {
      const dur = Math.round(song.endTime - song.startTime);
      console.log(
        `  ${formatTime(song.startTime)} - ${formatTime(song.endTime)} (${dur}s)`
      );
      console.log(`    ${song.title} - ${song.artists.join(', ')}`);
    }

    console.log(`\n${'═'.repeat(60)}`);
    console.log(`Gaps (for Whisper): ${gaps.length}`);
    console.log(`${'═'.repeat(60)}`);

    for (const gap of gaps) {
      console.log(
        `  ${formatTime(gap.startTime)} - ${formatTime(gap.endTime)} (${Math.round(gap.duration)}s)`
      );
    }

    console.log(`\n${'─'.repeat(60)}`);
    console.log(`Summary:`);
    console.log(`  Music:   ${formatTime(totalSongDuration)} (${Math.round((totalSongDuration / duration) * 100)}%)`);
    console.log(`  Talking: ${formatTime(totalGapDuration)} (${Math.round((totalGapDuration / duration) * 100)}%)`);
    console.log(`  API calls: ${totalScans}`);
  }

  // Save to file if requested
  if (values.output) {
    writeFileSync(values.output, JSON.stringify(result, null, 2));
    if (!values.json) {
      console.log(`\nSaved to: ${values.output}`);
    }
  } else if (!values.json) {
    // Auto-save to data directory
    if (!existsSync(OUTPUT_DIR)) {
      mkdirSync(OUTPUT_DIR, { recursive: true });
    }
    const outputPath = join(OUTPUT_DIR, `${audioName}.json`);
    writeFileSync(outputPath, JSON.stringify(result, null, 2));
    console.log(`\nSaved to: ${outputPath}`);
  }
}

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

main().catch((err) => {
  console.error('Error:', err.message || err);
  process.exit(1);
});
