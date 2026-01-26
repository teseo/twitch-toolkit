// Demucs vocal separation service

import { spawn } from 'child_process';
import { existsSync, mkdirSync } from 'fs';
import { basename, dirname } from 'path';

const DEMUCS_VENV = 'data/demucs-venv/bin/python';
const DEMUCS_OUTPUT_DIR = 'data/separated';

export interface DemucsOptions {
  outputDir?: string;
  force?: boolean;
  verbose?: boolean;
}

export interface SeparatedAudio {
  vocals: string;
  instrumental: string;
}

/**
 * Separate vocals from audio using Demucs
 * Returns paths to vocals and instrumental files
 */
export async function separateVocals(
  audioPath: string,
  options: DemucsOptions = {}
): Promise<SeparatedAudio> {
  const outputDir = options.outputDir || DEMUCS_OUTPUT_DIR;
  const audioName = basename(audioPath).replace(/\.[^.]+$/, '');

  // Demucs outputs to: outputDir/htdemucs/audioName/vocals.wav
  const vocalsPath = `${outputDir}/htdemucs/${audioName}/vocals.wav`;
  const instrumentalPath = `${outputDir}/htdemucs/${audioName}/no_vocals.wav`;

  // Check if already separated
  if (!options.force && existsSync(vocalsPath) && existsSync(instrumentalPath)) {
    if (options.verbose) {
      console.log(`  Using cached separation: ${vocalsPath}`);
    }
    return { vocals: vocalsPath, instrumental: instrumentalPath };
  }

  // Ensure output directory exists
  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }

  // Check if demucs venv exists
  if (!existsSync(DEMUCS_VENV)) {
    throw new Error(`Demucs venv not found at ${DEMUCS_VENV}. Run: python3.11 -m venv data/demucs-venv && data/demucs-venv/bin/pip install demucs`);
  }

  return new Promise((resolve, reject) => {
    const args = [
      '-m', 'demucs',
      '--two-stems=vocals',
      '-o', outputDir,
      audioPath,
    ];

    console.log(`Separating vocals: ${audioPath}`);
    const proc = spawn(DEMUCS_VENV, args);

    let stderr = '';
    const startTime = Date.now();
    const spinnerFrames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
    let frameIndex = 0;

    const progressInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      const mins = Math.floor(elapsed / 60);
      const secs = elapsed % 60;
      const timeStr = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
      const spinner = spinnerFrames[frameIndex % spinnerFrames.length];
      process.stdout.write(`\r  ${spinner} Demucs processing... ${timeStr}`);
      frameIndex++;
    }, 100);

    proc.stdout.on('data', (data: Buffer) => {
      if (options.verbose) {
        process.stdout.write('\r' + ' '.repeat(40) + '\r');
        console.log(data.toString().trim());
      }
    });

    proc.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
      // Demucs outputs progress to stderr
      if (options.verbose) {
        const line = data.toString().trim();
        if (line.includes('%')) {
          process.stdout.write('\r' + ' '.repeat(40) + '\r');
          process.stdout.write(`  ${line}`);
        }
      }
    });

    proc.on('close', (code) => {
      clearInterval(progressInterval);
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      process.stdout.write('\r' + ' '.repeat(40) + '\r');

      if (code === 0 && existsSync(vocalsPath)) {
        console.log(`  ✓ Separation completed in ${elapsed}s`);
        resolve({ vocals: vocalsPath, instrumental: instrumentalPath });
      } else {
        reject(new Error(`Demucs failed with code ${code}: ${stderr.slice(-500)}`));
      }
    });

    proc.on('error', (err) => {
      clearInterval(progressInterval);
      reject(err);
    });
  });
}

/**
 * Find audio segments above volume threshold
 * Scans audio in chunks and returns time ranges with sound above threshold
 */
export async function findAudioSegments(
  audioPath: string,
  options: {
    chunkSeconds?: number;
    volumeThreshold?: number;
    minDuration?: number;
    verbose?: boolean;
  } = {}
): Promise<Array<{ start: number; end: number; volume: number }>> {
  const { getAudioVolume } = await import('./audio-utils');

  const chunkSeconds = options.chunkSeconds || 10;
  const threshold = options.volumeThreshold ?? -28;
  const minDuration = options.minDuration || 20; // Minimum song duration

  // Get total duration
  const duration = await getAudioDuration(audioPath);
  const segments: Array<{ start: number; end: number; volume: number }> = [];
  const totalChunks = Math.ceil(duration / chunkSeconds);

  let currentSegment: { start: number; end: number; volume: number } | null = null;

  if (options.verbose) {
    console.log(`Scanning audio: ${totalChunks} chunks of ${chunkSeconds}s`);
  }

  // Progress indicator
  const spinnerFrames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  let frameIndex = 0;
  let chunkIndex = 0;

  for (let start = 0; start < duration; start += chunkSeconds) {
    const chunkDuration = Math.min(chunkSeconds, duration - start);
    chunkIndex++;

    // Show progress (non-verbose mode)
    if (!options.verbose) {
      const percent = Math.round((chunkIndex / totalChunks) * 100);
      const spinner = spinnerFrames[frameIndex % spinnerFrames.length];
      process.stdout.write(`\r  ${spinner} Scanning... ${percent}% (${formatTime(start)})`);
      frameIndex++;
    }

    try {
      const info = await getAudioVolume(audioPath, start, chunkDuration);
      const hasVocals = info.meanVolume >= threshold;

      if (hasVocals) {
        if (!currentSegment) {
          currentSegment = { start, end: start + chunkDuration, volume: info.meanVolume };
        } else {
          currentSegment.end = start + chunkDuration;
          // Keep track of average volume
          currentSegment.volume = (currentSegment.volume + info.meanVolume) / 2;
        }
      } else {
        if (currentSegment && (currentSegment.end - currentSegment.start) >= minDuration) {
          segments.push(currentSegment);
        }
        currentSegment = null;
      }

      if (options.verbose) {
        const icon = hasVocals ? '🎤' : '🔇';
        console.log(`  ${formatTime(start)} ${icon} ${info.meanVolume.toFixed(1)} dB`);
      }
    } catch (error) {
      // Skip chunks that fail
    }
  }

  // Clear progress line
  if (!options.verbose) {
    process.stdout.write('\r' + ' '.repeat(50) + '\r');
  }

  // Don't forget the last segment
  if (currentSegment && (currentSegment.end - currentSegment.start) >= minDuration) {
    segments.push(currentSegment);
  }

  return segments;
}

/**
 * Get audio duration using ffprobe
 */
async function getAudioDuration(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath,
    ]);

    let stdout = '';
    proc.stdout.on('data', (data: Buffer) => {
      stdout += data.toString();
    });

    proc.on('close', (code) => {
      if (code === 0) {
        resolve(parseFloat(stdout.trim()));
      } else {
        reject(new Error(`ffprobe failed with code ${code}`));
      }
    });

    proc.on('error', reject);
  });
}

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}
