// YouTube audio downloader using yt-dlp

import { spawn } from 'child_process';
import { existsSync, mkdirSync } from 'fs';
import type { DownloadOptions, DownloadProgress } from '../types';

const DEFAULT_OUTPUT_DIR = 'data/audio';

/**
 * Download audio from YouTube video
 */
export async function downloadYouTubeAudio(
  videoId: string,
  options: DownloadOptions = {}
): Promise<string> {
  const outputDir = options.outputDir || DEFAULT_OUTPUT_DIR;

  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }

  // Check for existing file (any audio format)
  const extensions = ['m4a', 'webm', 'opus', 'mp3'];
  for (const ext of extensions) {
    const existing = `${outputDir}/${videoId}.${ext}`;
    if (!options.force && existsSync(existing)) {
      return existing;
    }
  }

  const outputTemplate = `${outputDir}/${videoId}.%(ext)s`;
  const url = `https://youtube.com/watch?v=${videoId}`;

  return new Promise((resolve, reject) => {
    // Download best audio without conversion (saves ~2min)
    const args = [
      '-f', 'bestaudio',
      '-o', outputTemplate,
      url,
    ];

    const proc = spawn('yt-dlp', args);
    let stderr = '';

    proc.stdout.on('data', (data: Buffer) => {
      const line = data.toString();

      // Parse progress
      const match = line.match(/\[download\]\s+(\d+\.?\d*)%.*?at\s+(\S+).*?ETA\s+(\S+)/);
      if (match && options.onProgress) {
        const progress: DownloadProgress = {
          percent: parseFloat(match[1]),
          speed: match[2],
          eta: match[3],
        };
        options.onProgress(progress);
      }
    });

    proc.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      if (code === 0) {
        // Find the downloaded file
        for (const ext of extensions) {
          const path = `${outputDir}/${videoId}.${ext}`;
          if (existsSync(path)) {
            resolve(path);
            return;
          }
        }
        reject(new Error('Downloaded file not found'));
      } else {
        reject(new Error(`yt-dlp failed with code ${code}: ${stderr}`));
      }
    });

    proc.on('error', reject);
  });
}

/**
 * Download video from YouTube
 */
export async function downloadYouTubeVideo(
  videoId: string,
  options: DownloadOptions = {}
): Promise<string> {
  const outputDir = options.outputDir || 'data/videos';

  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }

  const outputPath = `${outputDir}/${videoId}.mp4`;
  const url = `https://youtube.com/watch?v=${videoId}`;

  return new Promise((resolve, reject) => {
    const args = [
      '-f', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best',
      '-o', outputPath,
      url,
    ];

    const proc = spawn('yt-dlp', args);
    let stderr = '';

    proc.stdout.on('data', (data: Buffer) => {
      const line = data.toString();
      const match = line.match(/\[download\]\s+(\d+\.?\d*)%.*?at\s+(\S+).*?ETA\s+(\S+)/);
      if (match && options.onProgress) {
        options.onProgress({
          percent: parseFloat(match[1]),
          speed: match[2],
          eta: match[3],
        });
      }
    });

    proc.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      if (code === 0) {
        resolve(outputPath);
      } else {
        reject(new Error(`yt-dlp failed with code ${code}: ${stderr}`));
      }
    });

    proc.on('error', reject);
  });
}
