#!/usr/bin/env bun
// Main CLI: Score highlights from transcript

import { loadRootEnv } from '@toolkit/shared';
loadRootEnv();

import { parseArgs } from 'util';
import { existsSync } from 'fs';
import { scoreHighlights, readHighlights } from '../services/highlight-scorer';
import { readTranscript, transcribeAudio } from '../services/transcriber';
import { getLocalVideoInfo, createLocalSourceMetadata, createYouTubeSourceMetadata } from '../services/local-video';
import { downloadYouTubeAudio } from '@toolkit/api';
import type { ProviderName } from '@toolkit/llm';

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
    'chunk-minutes': { type: 'string', default: '2' },
    'min-score': { type: 'string', default: '7' },
    'skip-minutes': { type: 'string', default: '0' },
    force: { type: 'boolean', short: 'f', default: false },
    provider: { type: 'string', short: 'p', default: 'deepseek' },
    'detect-lyrics': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(`
Usage: bun run score <videoId> [options]
       bun run score --id <videoId> [options]
       bun run score --local <path> [options]

Options:
  --id, -i <videoId>      Video ID (use this for IDs starting with -)
  --local, -l <path>      Local video/audio file
  --chunk-minutes <n>     Chunk size in minutes (default: 2)
  --min-score <n>         Minimum score to include (default: 7)
  --skip-minutes <n>      Skip first N minutes (default: 0)
  --force, -f             Regenerate even if exists
  --provider, -p <name>   LLM provider: ollama, deepseek (default: deepseek)
  --detect-lyrics         Enable lyrics detection
  --help, -h              Show this help
`);
  process.exit(0);
}

async function main() {
  let videoId: string;
  let audioPath: string;

  if (values.local) {
    // Local file
    const info = getLocalVideoInfo(values.local);
    videoId = info.id;
    audioPath = info.absolutePath;

    console.log(`Processing local file: ${info.filename}`);
    console.log(`Generated ID: ${videoId}`);

    // Transcribe if needed
    let transcript = readTranscript(videoId);
    if (!transcript) {
      console.log('Transcribing audio...');
      transcript = await transcribeAudio(audioPath, videoId);
    }
  } else if (values.id || positionals[0]) {
    // YouTube video
    videoId = values.id || positionals[0];

    console.log(`Processing YouTube video: ${videoId}`);

    // Download if needed
    let existingAudio = findAudioFile(videoId);
    if (!existingAudio) {
      console.log('Downloading audio...');
      audioPath = await downloadYouTubeAudio(videoId, {
        onProgress: (p) => console.log(`  ${p.percent.toFixed(1)}% at ${p.speed}`),
      });
    } else {
      audioPath = existingAudio;
    }

    // Transcribe if needed
    let transcript = readTranscript(videoId);
    if (!transcript) {
      console.log('Transcribing audio...');
      transcript = await transcribeAudio(audioPath, videoId);
    }
  } else {
    console.error('Error: Provide a video ID or use --local <path>');
    process.exit(1);
  }

  // Read transcript
  const transcript = readTranscript(videoId);
  if (!transcript) {
    console.error('Error: Transcript not found');
    process.exit(1);
  }

  console.log(`Transcript: ${transcript.wordTimings.length} words, ${Math.round(transcript.durationSeconds / 60)} minutes`);

  // Score highlights
  const result = await scoreHighlights(videoId, transcript.wordTimings, {
    chunkMinutes: parseInt(values['chunk-minutes'] || '2', 10),
    minScore: parseInt(values['min-score'] || '7', 10),
    skipMinutes: parseInt(values['skip-minutes'] || '0', 10),
    force: values.force,
    provider: (values.provider || 'ollama') as ProviderName,
    detectLyrics: values['detect-lyrics'],
  });

  // Print results
  console.log(`\nResults:`);
  console.log(`  Total chunks: ${result.totalChunks}`);
  console.log(`  Highlights found: ${result.highlights.length}`);
  console.log(`  Output: ${result.outputPath}`);

  if (result.highlights.length > 0) {
    console.log(`\nTop highlights:`);
    for (const h of result.highlights.slice(0, 5)) {
      console.log(`  [${h.startTimeFormatted}] Score ${h.score}: ${h.reason.slice(0, 60)}`);
    }
  }
}

main().catch(console.error);
