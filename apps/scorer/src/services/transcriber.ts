// Audio transcription using FluidAudio or Whisper.cpp

import { spawn, spawnSync } from 'child_process';
import { existsSync, readFileSync, mkdirSync, writeFileSync, unlinkSync } from 'fs';
import { expandHome } from '@toolkit/shared';
import type { TranscriptResult } from '@toolkit/shared';
import { transcribeWithWhisper } from './whisper-transcriber';

const DEFAULT_FLUIDAUDIO_PATH = '~/FluidAudio';
const TRANSCRIPTS_DIR = 'data/transcripts';
const TEMP_DIR = 'data/temp';

export type TranscriberBackend = 'fluidaudio' | 'whisper';

export interface TranscribeOptions {
  backend?: TranscriberBackend;
  fluidAudioPath?: string;
  whisperModel?: string;
  outputDir?: string;
  force?: boolean;
  verbose?: boolean;
}

/**
 * Convert audio to 16kHz mono WAV (optimal for Whisper/FluidAudio)
 */
async function convertTo16kMono(inputPath: string, outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const args = [
      '-i', inputPath,
      '-ar', '16000',
      '-ac', '1',
      '-acodec', 'pcm_s16le',
      '-y',
      outputPath,
    ];

    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';

    proc.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`ffmpeg failed: ${stderr.slice(-200)}`));
      }
    });

    proc.on('error', reject);
  });
}

/**
 * Check if audio needs conversion (not already 16kHz mono WAV)
 */
function needsConversion(audioPath: string): boolean {
  // Always convert unless it's already a -16k.wav file
  return !audioPath.endsWith('-16k.wav');
}

/**
 * Read existing transcript
 */
export function readTranscript(videoId: string, outputDir = TRANSCRIPTS_DIR): TranscriptResult | null {
  const path = `${outputDir}/${videoId}.json`;

  if (!existsSync(path)) {
    return null;
  }

  try {
    return JSON.parse(readFileSync(path, 'utf-8')) as TranscriptResult;
  } catch {
    return null;
  }
}

/**
 * Transcribe audio file
 */
export async function transcribeAudio(
  audioPath: string,
  videoId: string,
  options: TranscribeOptions = {}
): Promise<TranscriptResult> {
  const fluidAudioPath = expandHome(options.fluidAudioPath || process.env.FLUIDAUDIO_PATH || DEFAULT_FLUIDAUDIO_PATH);
  const outputDir = options.outputDir || TRANSCRIPTS_DIR;
  const outputPath = `${outputDir}/${videoId}.json`;

  // Check existing
  if (!options.force && existsSync(outputPath)) {
    const existing = readTranscript(videoId, outputDir);
    if (existing) {
      console.log(`Using cached transcript: ${outputPath}`);
      return existing;
    }
  }

  // Ensure directories exist
  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }
  if (!existsSync(TEMP_DIR)) {
    mkdirSync(TEMP_DIR, { recursive: true });
  }

  // Convert to 16kHz mono if needed
  let processPath = audioPath;
  let tempFile: string | null = null;

  if (needsConversion(audioPath)) {
    tempFile = `${TEMP_DIR}/${videoId}-16k.wav`;
    console.log(`Converting to 16kHz mono...`);
    await convertTo16kMono(audioPath, tempFile);
    processPath = tempFile;
    console.log(`  ✓ Converted`);
  }

  // Run FluidAudio
  try {
    const result = await runFluidAudio(processPath, outputPath, fluidAudioPath, options.verbose);

    // Cleanup temp file
    if (tempFile && existsSync(tempFile)) {
      unlinkSync(tempFile);
    }

    return result;
  } catch (error) {
    // Cleanup temp file on error too
    if (tempFile && existsSync(tempFile)) {
      unlinkSync(tempFile);
    }
    throw error;
  }
}

async function runFluidAudio(
  audioPath: string,
  outputPath: string,
  fluidAudioPath: string,
  verbose?: boolean
): Promise<TranscriptResult> {
  return new Promise((resolve, reject) => {
    const args = [
      'run',
      '--package-path', fluidAudioPath,
      'fluidaudiocli',
      'transcribe',
      audioPath,
      '--output-json', outputPath,
    ];

    console.log(`Transcribing: ${audioPath}`);
    const proc = spawn('swift', args);

    let stderr = '';
    const startTime = Date.now();
    const spinnerFrames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
    let frameIndex = 0;

    // Progress indicator
    const progressInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      const mins = Math.floor(elapsed / 60);
      const secs = elapsed % 60;
      const timeStr = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
      const spinner = spinnerFrames[frameIndex % spinnerFrames.length];
      process.stdout.write(`\r  ${spinner} Processing... ${timeStr}`);
      frameIndex++;
    }, 100);

    proc.stdout.on('data', (data: Buffer) => {
      if (verbose) {
        process.stdout.write('\r' + ' '.repeat(30) + '\r');
        console.log(data.toString().trim());
      }
    });

    proc.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      clearInterval(progressInterval);
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      process.stdout.write('\r' + ' '.repeat(30) + '\r');
      console.log(`  ✓ Completed in ${elapsed}s`);

      if (code === 0) {
        const outputDir = outputPath.substring(0, outputPath.lastIndexOf('/'));
        const videoId = outputPath.split('/').pop()?.replace('.json', '') || '';
        const result = readTranscript(videoId, outputDir);
        if (result) {
          resolve(result);
        } else {
          reject(new Error('Transcript file not created'));
        }
      } else {
        reject(new Error(`FluidAudio failed with code ${code}: ${stderr}`));
      }
    });

    proc.on('error', (err) => {
      clearInterval(progressInterval);
      reject(err);
    });
  });
}
