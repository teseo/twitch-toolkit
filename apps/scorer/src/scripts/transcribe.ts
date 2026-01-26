#!/usr/bin/env bun
// CLI: Transcribe audio file

import { loadRootEnv } from '@toolkit/shared';
loadRootEnv();

import { parseArgs } from 'util';
import { existsSync } from 'fs';
import { transcribeAudio } from '../services/transcriber';
import { getLocalVideoInfo } from '../services/local-video';

function findAudioFile(videoId: string, dir = 'data/audio'): string | null {
  const extensions = ['m4a', 'webm', 'opus', 'mp3'];
  for (const ext of extensions) {
    const path = `${dir}/${videoId}.${ext}`;
    if (existsSync(path)) return path;
  }
  return null;
}

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    id: { type: 'string', short: 'i' },
    local: { type: 'string', short: 'l' },
    force: { type: 'boolean', short: 'f', default: false },
    verbose: { type: 'boolean', short: 'v', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(`
Usage: bun run transcribe <videoId>
       bun run transcribe --id <videoId>
       bun run transcribe --local <path>

Options:
  --id, -i <videoId>   Video ID (use this for IDs starting with -)
  --local, -l <path>   Local audio/video file
  --force, -f          Re-transcribe even if exists
  --verbose, -v        Show FluidAudio output
  --help, -h           Show this help
`);
  process.exit(0);
}

async function main() {
  let videoId: string;
  let audioPath: string;

  if (values.local) {
    const info = getLocalVideoInfo(values.local);
    videoId = info.id;
    audioPath = info.absolutePath;
    console.log(`Transcribing: ${info.filename} (ID: ${videoId})`);
  } else if (values.id || positionals[0]) {
    videoId = values.id || positionals[0];
    const found = findAudioFile(videoId);
    if (!found) {
      console.error(`Error: Audio file not found for ${videoId}. Download it first.`);
      process.exit(1);
    }
    audioPath = found;
    console.log(`Transcribing YouTube audio: ${videoId} (${audioPath})`);
  } else {
    console.error('Error: Provide a video ID or use --local <path>');
    process.exit(1);
  }

  const result = await transcribeAudio(audioPath, videoId, { force: values.force, verbose: values.verbose });

  // Calculate duration from last word if not set
  const duration = result.durationSeconds ||
    (result.wordTimings.length > 0 ? result.wordTimings[result.wordTimings.length - 1].endTime : 0);

  console.log(`\nTranscription complete:`);
  console.log(`  Words: ${result.wordTimings.length}`);
  console.log(`  Duration: ${Math.round(duration / 60)} minutes`);
  console.log(`  Confidence: ${(result.confidence * 100).toFixed(1)}%`);
}

main().catch(console.error);
