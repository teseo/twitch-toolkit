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

    proc.stdout.on('data', (data: Buffer) => {
      console.log(data.toString().trim());
    });

    proc.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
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

    proc.on('error', reject);
  });
}
