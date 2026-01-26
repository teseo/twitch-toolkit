// Search providers tests

import { describe, it, expect, mock, afterEach } from 'bun:test';
import {
  createSearchProvider,
  getAvailableProviders,
  isProviderAvailable,
  BraveSearch,
  GeniusSearch,
  SEARCH_PROVIDERS,
  type SearchProviderName,
} from '../src/search';

describe('Search Providers Registry', () => {
  it('should have all expected providers', () => {
    expect(SEARCH_PROVIDERS.brave).toBeDefined();
    expect(SEARCH_PROVIDERS.genius).toBeDefined();
  });

  it('should have correct env keys', () => {
    expect(SEARCH_PROVIDERS.brave.envKey).toBe('BRAVE_API_KEY');
    expect(SEARCH_PROVIDERS.genius.envKey).toBe('GENIUS_API_KEY');
  });

  it('getAvailableProviders returns all provider names', () => {
    const providers = getAvailableProviders();
    expect(providers).toContain('brave');
    expect(providers).toContain('genius');
  });
});

describe('createSearchProvider Factory', () => {
  it('should create BraveSearch with explicit apiKey', () => {
    const provider = createSearchProvider('brave', { apiKey: 'test-key' });
    expect(provider.name).toBe('brave');
    expect(provider).toBeInstanceOf(BraveSearch);
  });

  it('should create GeniusSearch with explicit apiKey', () => {
    const provider = createSearchProvider('genius', { apiKey: 'test-key' });
    expect(provider.name).toBe('genius');
    expect(provider).toBeInstanceOf(GeniusSearch);
  });

  it('should throw for unknown provider', () => {
    expect(() => {
      createSearchProvider('unknown' as SearchProviderName, { apiKey: 'test' });
    }).toThrow('Unknown search provider');
  });

  it('should throw when no apiKey provided and env not set', () => {
    const originalEnv = process.env.BRAVE_API_KEY;
    delete process.env.BRAVE_API_KEY;

    expect(() => {
      createSearchProvider('brave');
    }).toThrow('Missing API key');

    if (originalEnv) {
      process.env.BRAVE_API_KEY = originalEnv;
    }
  });

  it('should use env variable when apiKey not provided', () => {
    const originalEnv = process.env.GENIUS_API_KEY;
    process.env.GENIUS_API_KEY = 'env-api-key';

    const provider = createSearchProvider('genius');
    expect(provider.name).toBe('genius');

    if (originalEnv) {
      process.env.GENIUS_API_KEY = originalEnv;
    } else {
      delete process.env.GENIUS_API_KEY;
    }
  });
});

describe('BraveSearch', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('should parse Brave API response correctly', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            web: {
              results: [
                {
                  title: 'Test Result',
                  url: 'https://example.com',
                  description: 'Test description',
                },
              ],
            },
          }),
      } as Response)
    );

    const brave = new BraveSearch({ apiKey: 'test-key' });
    const results = await brave.search('test query');

    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('Test Result');
    expect(results[0].url).toBe('https://example.com');
    expect(results[0].description).toBe('Test description');
  });

  it('should clean HTML entities', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            web: {
              results: [
                {
                  title: 'Test &amp; Result',
                  url: 'https://example.com',
                  description: '&lt;bold&gt;text&lt;/bold&gt;',
                },
              ],
            },
          }),
      } as Response)
    );

    const brave = new BraveSearch({ apiKey: 'test-key' });
    const results = await brave.search('test');

    expect(results[0].title).toBe('Test & Result');
    expect(results[0].description).toBe('text');
  });

  it('should throw on API error', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({
        ok: false,
        status: 401,
      } as Response)
    );

    const brave = new BraveSearch({ apiKey: 'bad-key' });
    await expect(brave.search('test')).rejects.toThrow('Brave Search error: 401');
  });
});

describe('GeniusSearch', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('should parse Genius API response correctly', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            response: {
              hits: [
                {
                  result: {
                    title: 'Bohemian Rhapsody',
                    url: 'https://genius.com/Queen-bohemian-rhapsody-lyrics',
                    primary_artist: { name: 'Queen' },
                  },
                },
              ],
            },
          }),
      } as Response)
    );

    const genius = new GeniusSearch({ apiKey: 'test-key' });
    const results = await genius.search('mama just killed a man');

    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('Bohemian Rhapsody');
    expect(results[0].artist).toBe('Queen');
    expect(results[0].confidence).toBe(1.0);
  });

  it('should calculate decreasing confidence for subsequent results', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            response: {
              hits: [
                { result: { title: 'Song 1', url: 'url1', primary_artist: { name: 'Artist 1' } } },
                { result: { title: 'Song 2', url: 'url2', primary_artist: { name: 'Artist 2' } } },
                { result: { title: 'Song 3', url: 'url3', primary_artist: { name: 'Artist 3' } } },
              ],
            },
          }),
      } as Response)
    );

    const genius = new GeniusSearch({ apiKey: 'test-key' });
    const results = await genius.search('lyrics');

    expect(results[0].confidence).toBe(1.0);
    expect(results[1].confidence).toBe(0.9);
    expect(results[2].confidence).toBe(0.8);
  });

  it('should throw on API error', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({
        ok: false,
        status: 403,
      } as Response)
    );

    const genius = new GeniusSearch({ apiKey: 'bad-key' });
    await expect(genius.search('test')).rejects.toThrow('Genius API error: 403');
  });
});

describe('isProviderAvailable', () => {
  it('should return false when env not set', () => {
    const originalEnv = process.env.BRAVE_API_KEY;
    delete process.env.BRAVE_API_KEY;

    expect(isProviderAvailable('brave')).toBe(false);

    if (originalEnv) {
      process.env.BRAVE_API_KEY = originalEnv;
    }
  });

  it('should return true when env is set', () => {
    const originalEnv = process.env.GENIUS_API_KEY;
    process.env.GENIUS_API_KEY = 'test-key';

    expect(isProviderAvailable('genius')).toBe(true);

    if (originalEnv) {
      process.env.GENIUS_API_KEY = originalEnv;
    } else {
      delete process.env.GENIUS_API_KEY;
    }
  });
});
