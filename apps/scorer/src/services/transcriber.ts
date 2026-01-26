// Audio transcription using FluidAudio (Whisper)

import { spawn } from 'child_process';
import { existsSync, readFileSync, mkdirSync } from 'fs';
import { expandHome } from '@toolkit/shared';
import type { TranscriptResult } from '@toolkit/shared';

const DEFAULT_FLUIDAUDIO_PATH = '~/FluidAudio';
const TRANSCRIPTS_DIR = 'data/transcripts';

export interface TranscribeOptions {
  fluidAudioPath?: string;
  outputDir?: string;
  force?: boolean;
  verbose?: boolean;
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
    if (existing) return existing;
  }

  // Ensure output directory exists
  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }

  // Run FluidAudio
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
      if (options.verbose) {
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
