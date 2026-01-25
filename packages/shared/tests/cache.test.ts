import { describe, expect, test, mock, beforeEach, afterEach } from "bun:test";
import { rm } from "fs/promises";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "fs";

const TEST_CACHE_DIR = "data/cache/test-namespace";

// Cache utilities
function hashKey(key: string): string {
  return Bun.hash(key).toString(16).slice(0, 16);
}

interface CacheOptions {
  namespace?: string;
}

async function getCached<T>(key: string, options: CacheOptions = {}): Promise<T | null> {
  const namespace = options.namespace || "default";
  const cacheDir = `data/cache/${namespace}`;
  const hash = hashKey(key);
  const cachePath = `${cacheDir}/${hash}.json`;

  if (!existsSync(cachePath)) {
    return null;
  }

  try {
    const content = JSON.parse(readFileSync(cachePath, "utf-8"));
    if (content.key !== key) {
      return null; // Hash collision
    }
    return content.value as T;
  } catch {
    return null;
  }
}

async function setCache<T>(key: string, value: T, options: CacheOptions = {}): Promise<void> {
  const namespace = options.namespace || "default";
  const cacheDir = `data/cache/${namespace}`;
  const hash = hashKey(key);
  const cachePath = `${cacheDir}/${hash}.json`;

  if (!existsSync(cacheDir)) {
    mkdirSync(cacheDir, { recursive: true });
  }

  writeFileSync(cachePath, JSON.stringify({ key, value }));
}

interface WithCacheResult<T> {
  value: T;
  fromCache: boolean;
}

async function withCache<T>(
  key: string,
  fn: () => Promise<T>,
  options: CacheOptions = {}
): Promise<WithCacheResult<T>> {
  const cached = await getCached<T>(key, options);
  if (cached !== null) {
    return { value: cached, fromCache: true };
  }

  const value = await fn();
  await setCache(key, value, options);
  return { value, fromCache: false };
}

describe("hashKey", () => {
  test("produces consistent hash for same input", () => {
    const hash1 = hashKey("test input");
    const hash2 = hashKey("test input");
    expect(hash1).toBe(hash2);
  });

  test("produces different hash for different input", () => {
    const hash1 = hashKey("input 1");
    const hash2 = hashKey("input 2");
    expect(hash1).not.toBe(hash2);
  });

  test("produces 16 character hash", () => {
    const hash = hashKey("any input");
    expect(hash.length).toBe(16);
  });

  test("produces hexadecimal hash", () => {
    const hash = hashKey("test");
    expect(hash).toMatch(/^[0-9a-f]+$/);
  });
});

describe("cache operations", () => {
  beforeEach(async () => {
    // Clean up test cache before each test
    if (existsSync(TEST_CACHE_DIR)) {
      await rm(TEST_CACHE_DIR, { recursive: true });
    }
  });

  afterEach(async () => {
    // Clean up test cache after each test
    if (existsSync(TEST_CACHE_DIR)) {
      await rm(TEST_CACHE_DIR, { recursive: true });
    }
  });

  test("getCached returns null for non-existent key", async () => {
    const result = await getCached("non-existent-key", { namespace: "test-namespace" });
    expect(result).toBeNull();
  });

  test("setCache and getCached work together", async () => {
    const key = "test-key";
    const value = { foo: "bar", count: 42 };

    await setCache(key, value, { namespace: "test-namespace" });
    const retrieved = await getCached(key, { namespace: "test-namespace" });

    expect(retrieved).toEqual(value);
  });

  test("getCached returns null for hash collision with different key", async () => {
    const key1 = "original-key";
    const value1 = { data: "original" };

    await setCache(key1, value1, { namespace: "test-namespace" });

    // Manually read and modify the cache file to simulate a collision
    const hash = hashKey(key1);
    const cachePath = `${TEST_CACHE_DIR}/${hash}.json`;
    const content = JSON.parse(readFileSync(cachePath, "utf-8"));
    content.key = "different-key"; // Simulate collision
    writeFileSync(cachePath, JSON.stringify(content));

    // Should return null because key doesn't match
    const result = await getCached(key1, { namespace: "test-namespace" });
    expect(result).toBeNull();
  });

  test("cache creates directory if not exists", async () => {
    const key = "new-key";
    const value = "new-value";

    expect(existsSync(TEST_CACHE_DIR)).toBe(false);

    await setCache(key, value, { namespace: "test-namespace" });

    expect(existsSync(TEST_CACHE_DIR)).toBe(true);
  });
});

describe("withCache", () => {
  beforeEach(async () => {
    if (existsSync(TEST_CACHE_DIR)) {
      await rm(TEST_CACHE_DIR, { recursive: true });
    }
  });

  afterEach(async () => {
    if (existsSync(TEST_CACHE_DIR)) {
      await rm(TEST_CACHE_DIR, { recursive: true });
    }
  });

  test("executes function on cache miss", async () => {
    const fn = mock(() => Promise.resolve("computed value"));

    const { value, fromCache } = await withCache(
      "test-key",
      fn,
      { namespace: "test-namespace" }
    );

    expect(value).toBe("computed value");
    expect(fromCache).toBe(false);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("returns cached value on cache hit", async () => {
    const fn = mock(() => Promise.resolve("computed value"));

    // First call - cache miss
    const result1 = await withCache("test-key", fn, { namespace: "test-namespace" });
    expect(result1.fromCache).toBe(false);
    expect(fn).toHaveBeenCalledTimes(1);

    // Second call - cache hit
    const result2 = await withCache("test-key", fn, { namespace: "test-namespace" });
    expect(result2.value).toBe("computed value");
    expect(result2.fromCache).toBe(true);
    expect(fn).toHaveBeenCalledTimes(1); // Not called again
  });

  test("different keys get different cache entries", async () => {
    let callCount = 0;
    const fn = mock(() => Promise.resolve(`value-${++callCount}`));

    const result1 = await withCache("key-1", fn, { namespace: "test-namespace" });
    const result2 = await withCache("key-2", fn, { namespace: "test-namespace" });

    expect(result1.value).toBe("value-1");
    expect(result2.value).toBe("value-2");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  test("caches complex objects", async () => {
    const complexValue = {
      nested: { data: [1, 2, 3] },
      string: "test",
      number: 42,
    };
    const fn = mock(() => Promise.resolve(complexValue));

    await withCache("complex-key", fn, { namespace: "test-namespace" });
    const { value, fromCache } = await withCache("complex-key", fn, { namespace: "test-namespace" });

    expect(fromCache).toBe(true);
    expect(value).toEqual(complexValue);
  });
});
