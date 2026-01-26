// Whisper transcription using whisper.cpp (whisper-cli)

import { spawn } from 'child_process';
import { existsSync } from 'fs';
import type { WordTiming } from '@toolkit/shared';

const DEFAULT_MODEL = '~/.whisper/ggml-large-v3.bin';

export interface WhisperSegment {
  start: number;
  end: number;
  text: string;
}

export interface WhisperResult {
  text: string;
  segments: WhisperSegment[];
  wordTimings: WordTiming[];
}

export interface WhisperOptions {
  model?: string;
  language?: string;
  verbose?: boolean;
}

/**
 * Parse whisper-cli timestamp format [HH:MM:SS.mmm --> HH:MM:SS.mmm]
 */
function parseTimestamp(ts: string): number {
  const parts = ts.split(':');
  const hours = parseInt(parts[0], 10);
  const minutes = parseInt(parts[1], 10);
  const seconds = parseFloat(parts[2]);
  return hours * 3600 + minutes * 60 + seconds;
}

/**
 * Expand home directory in path
 */
function expandHome(path: string): string {
  if (path.startsWith('~/')) {
    return path.replace('~', process.env.HOME || '');
  }
  return path;
}

/**
 * Transcribe audio file using whisper-cli
 */
export async function transcribeWithWhisper(
  audioPath: string,
  options: WhisperOptions = {}
): Promise<WhisperResult> {
  const model = expandHome(options.model || DEFAULT_MODEL);
  const language = options.language || 'es';

  if (!existsSync(model)) {
    throw new Error(`Whisper model not found: ${model}. Download with: whisper-cli --download-model large-v3`);
  }

  if (!existsSync(audioPath)) {
    throw new Error(`Audio file not found: ${audioPath}`);
  }

  return new Promise((resolve, reject) => {
    const args = [
      '-m', model,
      '-l', language,
      audioPath,
    ];

    if (options.verbose) {
      console.log(`Whisper: whisper-cli ${args.join(' ')}`);
    }

    const proc = spawn('whisper-cli', args);

    let stdout = '';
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
      process.stdout.write(`\r  ${spinner} Whisper processing... ${timeStr}`);
      frameIndex++;
    }, 100);

    proc.stdout.on('data', (data: Buffer) => {
      stdout += data.toString();
    });

    proc.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      clearInterval(progressInterval);
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      process.stdout.write('\r' + ' '.repeat(40) + '\r');

      if (code !== 0) {
        reject(new Error(`whisper-cli failed with code ${code}: ${stderr.slice(-500)}`));
        return;
      }

      console.log(`  ✓ Whisper completed in ${elapsed}s`);

      // Parse output: [00:00:00.000 --> 00:00:08.880] text
      const segments: WhisperSegment[] = [];
      const lines = stdout.split('\n');

      for (const line of lines) {
        const match = line.match(/^\[(\d{2}:\d{2}:\d{2}\.\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}\.\d{3})\]\s*(.*)$/);
        if (match) {
          const start = parseTimestamp(match[1]);
          const end = parseTimestamp(match[2]);
          const text = match[3].trim();
          if (text) {
            segments.push({ start, end, text });
          }
        }
      }

      // Combine all text
      const fullText = segments.map(s => s.text).join(' ');

      // Create word timings (approximate - spread words across segment duration)
      const wordTimings: WordTiming[] = [];
      for (const seg of segments) {
        const words = seg.text.split(/\s+/).filter(w => w.length > 0);
        const duration = seg.end - seg.start;
        const wordDuration = words.length > 0 ? duration / words.length : 0;

        for (let i = 0; i < words.length; i++) {
          wordTimings.push({
            word: words[i],
            startTime: seg.start + i * wordDuration,
            endTime: seg.start + (i + 1) * wordDuration,
            confidence: 1.0, // Whisper doesn't provide per-word confidence
          });
        }
      }

      resolve({
        text: fullText,
        segments,
        wordTimings,
      });
    });

    proc.on('error', (err) => {
      clearInterval(progressInterval);
      reject(err);
    });
  });
}
