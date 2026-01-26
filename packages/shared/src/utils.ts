// General utilities

import { createHash } from 'crypto';
import { existsSync } from 'fs';
import { dirname, join, resolve } from 'path';

/**
 * Generate SHA256 hash of a string (first 16 chars)
 */
export function hashString(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 16);
}

/**
 * Sleep for a specified number of milliseconds
 */
export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Generate a slug from a filename
 */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

/**
 * Check if a path is an audio-only file
 */
export function isAudioFile(path: string): boolean {
  const audioExtensions = ['.m4a', '.mp3', '.wav', '.flac', '.ogg', '.aac'];
  return audioExtensions.some(ext => path.toLowerCase().endsWith(ext));
}

/**
 * Check if a path is a video file
 */
export function isVideoFile(path: string): boolean {
  const videoExtensions = ['.mp4', '.mkv', '.webm', '.mov', '.avi'];
  return videoExtensions.some(ext => path.toLowerCase().endsWith(ext));
}

/**
 * Get filename without extension
 */
export function getFilenameWithoutExt(path: string): string {
  const filename = path.split('/').pop() || path;
  const lastDot = filename.lastIndexOf('.');
  return lastDot > 0 ? filename.slice(0, lastDot) : filename;
}

/**
 * Expand ~ to home directory
 */
export function expandHome(path: string): string {
  if (path.startsWith('~/')) {
    return path.replace('~', process.env.HOME || '');
  }
  return path;
}

/**
 * Extract JSON from LLM response text
 */
export function extractJSON<T>(text: string): T | null {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;

  try {
    return JSON.parse(match[0]) as T;
  } catch {
    return null;
  }
}

/**
 * Retry a function with exponential backoff
 */
export interface RetryOptions {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  retryableStatuses?: number[];
  onRetry?: (attempt: number, error: Error, delayMs: number) => void;
}

export class RetryableError extends Error {
  constructor(message: string, public statusCode?: number) {
    super(message);
    this.name = 'RetryableError';
  }
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const {
    maxRetries = 3,
    initialDelayMs = 1000,
    maxDelayMs = 8000,
    retryableStatuses = [429, 500, 502, 503, 504],
    onRetry,
  } = options;

  let lastError: Error | undefined;

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;

      if (attempt > maxRetries) break;

      const isRetryable =
        error instanceof RetryableError &&
        error.statusCode !== undefined &&
        retryableStatuses.includes(error.statusCode);

      if (!isRetryable) throw error;

      const delay = Math.min(initialDelayMs * Math.pow(2, attempt - 1), maxDelayMs);
      onRetry?.(attempt, lastError, delay);
      await sleep(delay);
    }
  }

  throw lastError;
}

/**
 * Find monorepo root by looking for package.json with workspaces
 */
function findMonorepoRoot(startDir: string = process.cwd()): string {
  let dir = resolve(startDir);
  while (dir !== dirname(dir)) {
    const pkgPath = join(dir, 'package.json');
    if (existsSync(pkgPath)) {
      try {
        const pkg = require(pkgPath);
        if (pkg.workspaces) {
          return dir;
        }
      } catch {
        // Continue searching
      }
    }
    dir = dirname(dir);
  }
  return process.cwd();
}

/**
 * Load .env file from monorepo root
 */
export function loadRootEnv(): void {
  const root = findMonorepoRoot();
  const envPath = join(root, '.env');
  if (existsSync(envPath)) {
    const { config } = require('dotenv');
    config({ path: envPath });
  }
}
