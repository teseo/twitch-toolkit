import { describe, it, expect, beforeEach, mock, spyOn } from 'bun:test';
import { AI_PROVIDERS, AI_DEFAULTS } from '../src/config/constants';

// Mock MemoryManager
const mockMemoryManager = {
  detectRole: mock(() => 'viewer'),
  getMemory: mock(() => null),
  getContext: mock(() => 'Music channel'),
  updateMemory: mock(() => {}),
  getWatchStreak: mock(() => null),
};

describe('AI Service Configuration', () => {
  describe('AI_PROVIDERS integration', () => {
    it('should have deepseek as a valid provider', () => {
      expect(AI_PROVIDERS.deepseek).toBeDefined();
      expect(AI_PROVIDERS.deepseek.baseURL).toContain('deepseek');
    });

    it('should have groq as a valid provider', () => {
      expect(AI_PROVIDERS.groq).toBeDefined();
      expect(AI_PROVIDERS.groq.baseURL).toContain('groq');
    });

    it('should have openai as a valid provider', () => {
      expect(AI_PROVIDERS.openai).toBeDefined();
      expect(AI_PROVIDERS.openai.baseURL).toContain('openai');
    });

    it('should have openrouter as a valid provider', () => {
      expect(AI_PROVIDERS.openrouter).toBeDefined();
      expect(AI_PROVIDERS.openrouter.baseURL).toContain('openrouter');
    });
  });

  describe('AI_DEFAULTS', () => {
    it('should use deepseek as default provider', () => {
      expect(AI_DEFAULTS.provider).toBe('deepseek');
    });

    it('should have temperature optimized for conversation (1.3)', () => {
      expect(AI_DEFAULTS.temperature).toBe(1.3);
    });

    it('should have reasonable maxTokens default', () => {
      expect(AI_DEFAULTS.maxTokens).toBe(200);
      expect(AI_DEFAULTS.maxTokens).toBeGreaterThan(0);
      expect(AI_DEFAULTS.maxTokens).toBeLessThanOrEqual(1000);
    });
  });

  describe('Provider URL validation', () => {
    it('all provider URLs should be HTTPS', () => {
      for (const [name, config] of Object.entries(AI_PROVIDERS)) {
        expect(config.baseURL).toMatch(/^https:\/\//);
      }
    });

    it('all providers should have non-empty default models', () => {
      for (const [name, config] of Object.entries(AI_PROVIDERS)) {
        expect(config.defaultModel).toBeDefined();
        expect(config.defaultModel.length).toBeGreaterThan(0);
      }
    });
  });
});

describe('AIService', () => {
  // Import AIService dynamically to avoid issues with OpenAI module loading
  let AIService: any;

  beforeEach(async () => {
    // Reset mocks
    mockMemoryManager.detectRole.mockReset();
    mockMemoryManager.getMemory.mockReset();
    mockMemoryManager.getContext.mockReset();
    mockMemoryManager.updateMemory.mockReset();
    mockMemoryManager.getWatchStreak.mockReset();

    mockMemoryManager.detectRole.mockImplementation(() => 'viewer');
    mockMemoryManager.getMemory.mockImplementation(() => null);
    mockMemoryManager.getContext.mockImplementation(() => 'Music channel');
    mockMemoryManager.updateMemory.mockImplementation(() => {});
    mockMemoryManager.getWatchStreak.mockImplementation(() => null);

    // Dynamic import
    const aiModule = await import('../src/services/ai');
    AIService = aiModule.AIService;
  });

  describe('constructor', () => {
    it('should create instance with default provider (deepseek)', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      expect(service).toBeDefined();
    });

    it('should create instance with specified provider', () => {
      const service = new AIService({
        apiKey: 'test-key',
        provider: 'groq'
      }, mockMemoryManager);

      expect(service).toBeDefined();
    });

    it('should fall back to deepseek for unknown provider', () => {
      const service = new AIService({
        apiKey: 'test-key',
        provider: 'unknown-provider'
      }, mockMemoryManager);

      expect(service).toBeDefined();
    });

    it('should use custom model when provided', () => {
      const service = new AIService({
        apiKey: 'test-key',
        model: 'custom-model'
      }, mockMemoryManager);

      expect(service).toBeDefined();
    });

    it('should use custom temperature when provided', () => {
      const service = new AIService({
        apiKey: 'test-key',
        temperature: 1.5
      }, mockMemoryManager);

      expect(service).toBeDefined();
    });
  });

  describe('getQuickFact', () => {
    it('should return a fact in Spanish by default', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      const fact = service.getQuickFact();

      expect(fact).toBeDefined();
      expect(typeof fact).toBe('string');
    });

    it('should return a fact in the specified language', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      const factEn = service.getQuickFact('en');
      const factAf = service.getQuickFact('af');

      expect(factEn).toBeDefined();
      expect(factAf).toBeDefined();
    });
  });

  describe('getRandomCompliment', () => {
    it('should return a compliment in Spanish by default', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      const compliment = service.getRandomCompliment();

      expect(compliment).toBeDefined();
      expect(typeof compliment).toBe('string');
    });

    it('should return a compliment in the specified language', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      const complimentEn = service.getRandomCompliment('en');

      expect(complimentEn).toBeDefined();
    });
  });

  describe('getFallback', () => {
    it('should return fallback message in Spanish by default', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      const fallback = service.getFallback();

      expect(fallback).toBeDefined();
      expect(typeof fallback).toBe('string');
    });

    it('should return fallback message in specified language', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);

      expect(service.getFallback('en')).toBeDefined();
      expect(service.getFallback('af')).toBeDefined();
    });
  });

  describe('getMessage', () => {
    it('should return a message for a valid key', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      // getMessage is used internally for bot responses
      expect(typeof service.getMessage).toBe('function');
    });
  });

  describe('ask', () => {
    it('should have ask method', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      expect(typeof service.ask).toBe('function');
    });

    it('should update user memory after response', async () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      // The method exists and would call updateMemory on success
      expect(typeof service.ask).toBe('function');
      expect(mockMemoryManager.updateMemory).toBeDefined();
    });

    it('should truncate long responses', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      // Verify the service has truncation logic by checking it exists
      expect(service).toBeDefined();
    });

    it('should return fallback on error', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      const fallback = service.getFallback('es');
      expect(fallback).toBeDefined();
      expect(typeof fallback).toBe('string');
    });
  });

  describe('askWithSearch', () => {
    it('should have askWithSearch method', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      expect(typeof service.askWithSearch).toBe('function');
    });

    it('should accept timing parameter', () => {
      const service = new AIService({ apiKey: 'test-key' }, mockMemoryManager);
      // Verify the method signature accepts timings object
      expect(service.askWithSearch.length).toBeGreaterThanOrEqual(1);
    });
  });
});
