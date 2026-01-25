// File-based LLM response cache

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { hashString } from '@toolkit/shared';

export interface CacheOptions {
  namespace?: string;
  cacheDir?: string;
}

interface CacheEntry<T> {
  key: string;
  value: T;
  timestamp: number;
}

const DEFAULT_CACHE_DIR = 'data/cache';

/**
 * Get cached value by key
 */
export function getCached<T>(key: string, options: CacheOptions = {}): T | null {
  const { namespace = 'default', cacheDir = DEFAULT_CACHE_DIR } = options;
  const hash = hashString(key);
  const dir = join(cacheDir, namespace);
  const path = join(dir, `${hash}.json`);

  if (!existsSync(path)) return null;

  try {
    const entry = JSON.parse(readFileSync(path, 'utf-8')) as CacheEntry<T>;
    // Verify key matches to avoid hash collisions
    if (entry.key !== key) return null;
    return entry.value;
  } catch {
    return null;
  }
}

/**
 * Set cache value
 */
export function setCache<T>(key: string, value: T, options: CacheOptions = {}): void {
  const { namespace = 'default', cacheDir = DEFAULT_CACHE_DIR } = options;
  const hash = hashString(key);
  const dir = join(cacheDir, namespace);

  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  const entry: CacheEntry<T> = {
    key,
    value,
    timestamp: Date.now(),
  };

  writeFileSync(join(dir, `${hash}.json`), JSON.stringify(entry, null, 2));
}

/**
 * Wrapper that caches async function results
 */
export async function withCache<T>(
  key: string,
  fn: () => Promise<T>,
  options: CacheOptions = {}
): Promise<{ value: T; fromCache: boolean }> {
  const cached = getCached<T>(key, options);
  if (cached !== null) {
    return { value: cached, fromCache: true };
  }

  const value = await fn();
  setCache(key, value, options);
  return { value, fromCache: false };
}
