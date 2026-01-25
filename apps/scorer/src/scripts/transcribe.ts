#!/usr/bin/env bun
// CLI: Transcribe audio file

import { parseArgs } from 'util';
import { transcribeAudio } from '../services/transcriber';
import { getLocalVideoInfo } from '../services/local-video';

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    local: { type: 'string', short: 'l' },
    force: { type: 'boolean', short: 'f', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(`
Usage: bun run transcribe <videoId>
       bun run transcribe --local <path>

Options:
  --local, -l <path>   Local audio/video file
  --force, -f          Re-transcribe even if exists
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
  } else if (positionals[0]) {
    videoId = positionals[0];
    audioPath = `data/audio/${videoId}.m4a`;
    console.log(`Transcribing YouTube audio: ${videoId}`);
  } else {
    console.error('Error: Provide a video ID or use --local <path>');
    process.exit(1);
  }

  const result = await transcribeAudio(audioPath, videoId, { force: values.force });

  console.log(`\nTranscription complete:`);
  console.log(`  Words: ${result.wordTimings.length}`);
  console.log(`  Duration: ${Math.round(result.durationSeconds / 60)} minutes`);
  console.log(`  Confidence: ${(result.confidence * 100).toFixed(1)}%`);
}

main().catch(console.error);
