// Clip extraction using ffmpeg

import { spawn } from 'child_process';
import { existsSync, mkdirSync, readFileSync } from 'fs';
import type { HighlightScore, SourceMetadata } from '@toolkit/shared';
import { isAudioFile } from '@toolkit/shared';

const CLIPS_DIR = 'data/clips';
const HIGHLIGHTS_DIR = 'data/highlights';

/**
 * Highlights file structure
 */
export interface HighlightsFile {
  highlights: HighlightScore[];
  source?: SourceMetadata;
}

/**
 * Read highlights from JSON file
 */
export function readHighlights(
  videoId: string,
  highlightsDir: string = HIGHLIGHTS_DIR
): HighlightsFile | null {
  const path = `${highlightsDir}/${videoId}.json`;

  if (!existsSync(path)) {
    return null;
  }

  try {
    const content = readFileSync(path, 'utf-8');
    return JSON.parse(content) as HighlightsFile;
  } catch {
    return null;
  }
}

export interface ExtractClipOptions {
  padding?: number;
  outputDir?: string;
}

/**
 * Extract a single clip from video/audio
 */
export async function extractClip(
  videoPath: string,
  highlight: HighlightScore,
  clipIndex: number,
  options: ExtractClipOptions = {}
): Promise<string> {
  const padding = options.padding || 5;
  const outputDir = options.outputDir || CLIPS_DIR;

  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }

  const startTime = Math.max(0, highlight.startTime - padding);
  const duration = highlight.endTime - highlight.startTime + padding * 2;

  const isAudio = isAudioFile(videoPath);
  const outputExt = isAudio ? 'm4a' : 'mp4';
  const timeFormatted = highlight.startTimeFormatted.replace(/:/g, '-');

  const outputPath = `${outputDir}/clip_${String(clipIndex + 1).padStart(2, '0')}_score${highlight.score}_${timeFormatted}.${outputExt}`;

  return new Promise((resolve, reject) => {
    let args: string[];

    if (isAudio) {
      // Audio-only: extract to m4a with AAC codec
      args = [
        '-y',
        '-ss', startTime.toString(),
        '-i', videoPath,
        '-t', duration.toString(),
        '-vn',
        '-c:a', 'aac',
        outputPath,
      ];
    } else {
      // Video: re-encode to H.264/AAC for MP4 compatibility
      args = [
        '-y',
        '-ss', startTime.toString(),
        '-i', videoPath,
        '-t', duration.toString(),
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-crf', '23',
        '-c:a', 'aac',
        outputPath,
      ];
    }

    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';

    proc.stderr?.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      if (code === 0) {
        resolve(outputPath);
      } else {
        reject(new Error(`ffmpeg failed with code ${code}: ${stderr}`));
      }
    });

    proc.on('error', reject);
  });
}

/**
 * Extract multiple clips from highlights
 */
export async function extractClips(
  videoPath: string,
  highlights: HighlightScore[],
  options: ExtractClipOptions & { top?: number } = {}
): Promise<string[]> {
  const top = options.top || 5;
  const topHighlights = highlights.slice(0, top);

  const isAudio = isAudioFile(videoPath);
  const mediaIcon = isAudio ? '🎵' : '📹';

  console.log(`\n${mediaIcon} Extracting ${topHighlights.length} clips...`);
  console.log(`   Source: ${videoPath}${isAudio ? ' (audio-only)' : ''}\n`);

  const clipPaths: string[] = [];

  for (let i = 0; i < topHighlights.length; i++) {
    const highlight = topHighlights[i];
    console.log(`[${i + 1}/${topHighlights.length}] ${highlight.startTimeFormatted} - ${highlight.endTimeFormatted} (Score: ${highlight.score})`);
    console.log(`  → ${highlight.reason.substring(0, 80)}...`);

    try {
      const clipPath = await extractClip(videoPath, highlight, i, options);
      clipPaths.push(clipPath);
      console.log(`  ✓ ${clipPath}\n`);
    } catch (error) {
      console.error(`  ✗ Error:`, error);
    }
  }

  return clipPaths;
}
