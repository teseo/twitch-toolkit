#!/usr/bin/env bun
// CLI: Transcribe audio file (only non-music segments by default)

import { loadRootEnv } from '@toolkit/shared';
loadRootEnv();

import { parseArgs } from 'util';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'fs';
import { spawn } from 'child_process';
import { transcribeAudio, readTranscript } from '../services/transcriber';
import { getLocalVideoInfo } from '../services/local-video';
import type { TranscriptResult, WordTiming } from '@toolkit/shared';

interface SongGap {
  startTime: number;
  endTime: number;
  duration: number;
}

interface SongDetectionResult {
  gaps: SongGap[];
  duration: number;
}

const SONG_DETECTION_DIR = 'data/song-detection';
const TRANSCRIPTS_DIR = 'data/transcripts';
const TEMP_DIR = 'data/temp';

function findAudioFile(videoId: string, dir = 'data/audio'): string | null {
  const extensions = ['m4a', 'webm', 'opus', 'mp3', 'wav'];
  for (const ext of extensions) {
    const path = `${dir}/${videoId}.${ext}`;
    if (existsSync(path)) return path;
  }
  return null;
}

function loadSongDetection(videoId: string): SongDetectionResult | null {
  const path = `${SONG_DETECTION_DIR}/${videoId}.json`;
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf-8'));
  } catch {
    return null;
  }
}

async function extractSegment(
  inputPath: string,
  outputPath: string,
  startTime: number,
  duration: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    const args = [
      '-ss', startTime.toString(),
      '-i', inputPath,
      '-t', duration.toString(),
      '-ar', '16000',
      '-ac', '1',
      '-acodec', 'pcm_s16le',
      '-y',
      outputPath,
    ];

    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    proc.on('close', (code) => code === 0 ? resolve() : reject(new Error(`ffmpeg failed`)));
    proc.on('error', reject);
  });
}

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    id: { type: 'string', short: 'i' },
    local: { type: 'string', short: 'l' },
    full: { type: 'boolean', default: false },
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

By default, only transcribes non-music segments (requires song detection first).
Use --full to transcribe the entire audio.

Options:
  --id, -i <videoId>   Video ID (use this for IDs starting with -)
  --local, -l <path>   Local audio/video file
  --full               Transcribe entire audio (ignore song detection)
  --force, -f          Re-transcribe even if exists
  --verbose, -v        Show detailed output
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
  } else {
    console.error('Error: Provide a video ID or use --local <path>');
    process.exit(1);
  }

  // Check for existing transcript
  const outputPath = `${TRANSCRIPTS_DIR}/${videoId}.json`;
  if (!values.force && existsSync(outputPath)) {
    const existing = readTranscript(videoId);
    if (existing) {
      console.log(`Using cached transcript: ${outputPath}`);
      console.log(`  Words: ${existing.wordTimings.length}`);
      return;
    }
  }

  // Check for song detection (gaps)
  const songDetection = loadSongDetection(videoId);

  if (!values.full && songDetection && songDetection.gaps.length > 0) {
    // Transcribe only gaps (non-music segments)
    await transcribeGapsOnly(videoId, audioPath, songDetection.gaps);
  } else {
    // Transcribe full audio
    if (!values.full && !songDetection) {
      console.log(`No song detection found. Run detect-songs-acrcloud first, or use --full.`);
      console.log(`Proceeding with full transcription...\n`);
    }
    console.log(`Transcribing full audio: ${audioPath}`);
    const result = await transcribeAudio(audioPath, videoId, { force: values.force, verbose: values.verbose });
    const duration = result.durationSeconds ||
      (result.wordTimings.length > 0 ? result.wordTimings[result.wordTimings.length - 1].endTime : 0);
    console.log(`\nTranscription complete:`);
    console.log(`  Words: ${result.wordTimings.length}`);
    console.log(`  Duration: ${Math.round(duration / 60)} minutes`);
  }
}

async function transcribeGapsOnly(videoId: string, audioPath: string, gaps: SongGap[]) {
  const totalGapDuration = gaps.reduce((acc, g) => acc + g.duration, 0);
  console.log(`\n🎙️  Transcribing ${gaps.length} speech segments (${formatTime(totalGapDuration)} total)\n`);

  // Ensure temp dir exists
  if (!existsSync(TEMP_DIR)) {
    mkdirSync(TEMP_DIR, { recursive: true });
  }
  if (!existsSync(TRANSCRIPTS_DIR)) {
    mkdirSync(TRANSCRIPTS_DIR, { recursive: true });
  }

  const allWordTimings: WordTiming[] = [];
  let totalWords = 0;

  for (let i = 0; i < gaps.length; i++) {
    const gap = gaps[i];
    const segmentFile = `${TEMP_DIR}/${videoId}-segment-${i}.wav`;

    console.log(`[${i + 1}/${gaps.length}] ${formatTime(gap.startTime)} - ${formatTime(gap.endTime)} (${Math.round(gap.duration)}s)`);

    // Extract segment
    process.stdout.write(`  Extracting...`);
    await extractSegment(audioPath, segmentFile, gap.startTime, gap.duration);
    process.stdout.write(` ✓\n`);

    // Transcribe segment
    const segmentId = `${videoId}-segment-${i}`;
    try {
      const result = await transcribeAudio(segmentFile, segmentId, { force: true, verbose: values.verbose });

      // Adjust timestamps to absolute position and add to collection
      for (const word of result.wordTimings) {
        allWordTimings.push({
          ...word,
          startTime: word.startTime + gap.startTime,
          endTime: word.endTime + gap.startTime,
        });
      }

      totalWords += result.wordTimings.length;
      console.log(`  Words: ${result.wordTimings.length}\n`);

      // Cleanup segment transcript
      const segmentTranscript = `${TRANSCRIPTS_DIR}/${segmentId}.json`;
      if (existsSync(segmentTranscript)) {
        const { unlinkSync } = await import('fs');
        unlinkSync(segmentTranscript);
      }
    } catch (error) {
      console.log(`  ⚠️  Failed: ${(error as Error).message}\n`);
    }

    // Cleanup segment audio
    if (existsSync(segmentFile)) {
      const { unlinkSync } = await import('fs');
      unlinkSync(segmentFile);
    }
  }

  // Save combined transcript
  const combinedResult: TranscriptResult = {
    text: allWordTimings.map(w => w.word).join(' '),
    wordTimings: allWordTimings,
    confidence: 1.0,
    durationSeconds: gaps[gaps.length - 1]?.endTime || 0,
  };

  const outputPath = `${TRANSCRIPTS_DIR}/${videoId}.json`;
  writeFileSync(outputPath, JSON.stringify(combinedResult, null, 2));

  console.log(`${'═'.repeat(50)}`);
  console.log(`Transcription complete:`);
  console.log(`  Segments: ${gaps.length}`);
  console.log(`  Total words: ${totalWords}`);
  console.log(`  Saved to: ${outputPath}`);
}

main().catch(console.error);
