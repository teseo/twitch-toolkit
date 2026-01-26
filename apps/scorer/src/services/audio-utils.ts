// Audio utilities using ffmpeg

import { spawn } from 'child_process';

export interface VolumeInfo {
  meanVolume: number;  // dB
  maxVolume: number;   // dB
}

/**
 * Get audio volume statistics for a file or segment
 * Uses ffmpeg's volumedetect filter
 *
 * @param filePath - Path to audio file
 * @param startTime - Optional start time in seconds
 * @param duration - Optional duration in seconds
 * @returns Volume info with mean and max in dB
 */
export async function getAudioVolume(
  filePath: string,
  startTime?: number,
  duration?: number
): Promise<VolumeInfo> {
  return new Promise((resolve, reject) => {
    const args: string[] = [];

    // Add seek if startTime provided
    if (startTime !== undefined) {
      args.push('-ss', startTime.toString());
    }

    args.push('-i', filePath);

    // Add duration if provided
    if (duration !== undefined) {
      args.push('-t', duration.toString());
    }

    // Volume detect filter
    args.push('-af', 'volumedetect', '-f', 'null', '-');

    const proc = spawn('ffmpeg', args);

    let stderr = '';

    proc.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      // Parse mean_volume and max_volume from stderr
      const meanMatch = stderr.match(/mean_volume:\s*(-?[\d.]+)\s*dB/);
      const maxMatch = stderr.match(/max_volume:\s*(-?[\d.]+)\s*dB/);

      if (meanMatch) {
        resolve({
          meanVolume: parseFloat(meanMatch[1]),
          maxVolume: maxMatch ? parseFloat(maxMatch[1]) : 0,
        });
      } else {
        reject(new Error(`Could not parse volume from ffmpeg output: ${stderr.slice(-500)}`));
      }
    });

    proc.on('error', reject);
  });
}

/**
 * Check if audio segment volume is below threshold (likely background music)
 *
 * @param filePath - Path to audio file
 * @param startTime - Start time in seconds
 * @param duration - Duration in seconds
 * @param threshold - Volume threshold in dB (default: -28)
 * @returns true if volume is too low (should skip Genius)
 */
export async function isLowVolume(
  filePath: string,
  startTime: number,
  duration: number,
  threshold = -28
): Promise<{ isLow: boolean; volume: number }> {
  try {
    const info = await getAudioVolume(filePath, startTime, duration);
    return {
      isLow: info.meanVolume < threshold,
      volume: info.meanVolume,
    };
  } catch (error) {
    // If we can't detect volume, assume it's fine
    console.warn(`Volume detection failed: ${error}`);
    return { isLow: false, volume: 0 };
  }
}
