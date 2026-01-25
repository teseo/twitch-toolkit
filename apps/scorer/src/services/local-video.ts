// Local video file utilities

import { existsSync, statSync } from 'fs';
import { resolve } from 'path';
import { hashString, expandHome, getFilenameWithoutExt, isAudioFile, isVideoFile } from '@toolkit/shared';
import type { LocalSourceMetadata, YouTubeSourceMetadata, SourceMetadata } from '@toolkit/shared';

export interface LocalVideoInfo {
  id: string;
  absolutePath: string;
  filename: string;
  extension: string;
  isAudioOnly: boolean;
}

/**
 * Generate deterministic ID from file path
 */
export function generateIdFromFilename(filePath: string): string {
  const absolutePath = resolve(expandHome(filePath));
  const filename = getFilenameWithoutExt(absolutePath);
  const hash = hashString(absolutePath);

  // Create slug from filename
  const slug = filename
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);

  return `${slug}_${hash.slice(0, 8)}`;
}

/**
 * Validate local video path
 */
export function validateLocalVideoPath(filePath: string): LocalVideoInfo {
  const absolutePath = resolve(expandHome(filePath));

  if (!existsSync(absolutePath)) {
    throw new Error(`File not found: ${absolutePath}`);
  }

  const stats = statSync(absolutePath);
  if (!stats.isFile()) {
    throw new Error(`Not a file: ${absolutePath}`);
  }

  const isAudio = isAudioFile(absolutePath);
  const isVideo = isVideoFile(absolutePath);

  if (!isAudio && !isVideo) {
    throw new Error(`Unsupported file type: ${absolutePath}`);
  }

  const filename = absolutePath.split('/').pop() || '';
  const extension = filename.includes('.') ? filename.split('.').pop() || '' : '';

  return {
    id: generateIdFromFilename(absolutePath),
    absolutePath,
    filename,
    extension,
    isAudioOnly: isAudio,
  };
}

/**
 * Get local video info
 */
export function getLocalVideoInfo(filePath: string): LocalVideoInfo {
  return validateLocalVideoPath(filePath);
}

/**
 * Create local source metadata
 */
export function createLocalSourceMetadata(filePath: string): LocalSourceMetadata {
  const absolutePath = resolve(expandHome(filePath));
  const filename = absolutePath.split('/').pop() || '';

  return {
    source: 'local',
    originalPath: absolutePath,
    filename,
  };
}

/**
 * Create YouTube source metadata
 */
export function createYouTubeSourceMetadata(videoId: string): YouTubeSourceMetadata {
  return {
    source: 'youtube',
    videoId,
  };
}
