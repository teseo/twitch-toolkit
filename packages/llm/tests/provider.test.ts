import { describe, expect, test, afterEach } from "bun:test";
import { createProvider, getDefaultProviderName, type ProviderName } from "../src/provider";
import { OllamaProvider } from "../src/providers/ollama";
import { DeepSeekProvider } from "../src/providers/deepseek";

describe("createProvider", () => {
  test("creates OllamaProvider for 'ollama'", () => {
    const provider = createProvider("ollama");
    expect(provider).toBeInstanceOf(OllamaProvider);
    expect(provider.name).toBe("ollama");
  });

  test("creates DeepSeekProvider for 'deepseek'", () => {
    const provider = createProvider("deepseek", { apiKey: "test-key" });
    expect(provider).toBeInstanceOf(DeepSeekProvider);
    expect(provider.name).toBe("deepseek");
  });

  test("throws error for unknown provider", () => {
    expect(() => createProvider("unknown" as ProviderName)).toThrow("Unknown provider: unknown");
  });
});

describe("getDefaultProviderName", () => {
  const originalEnv = Bun.env.LLM_PROVIDER;

  afterEach(() => {
    if (originalEnv !== undefined) {
      Bun.env.LLM_PROVIDER = originalEnv;
    } else {
      delete Bun.env.LLM_PROVIDER;
    }
  });

  test("throws when env is not set", () => {
    delete Bun.env.LLM_PROVIDER;
    expect(() => getDefaultProviderName()).toThrow("LLM_PROVIDER env required");
  });

  test("returns ollama when env is ollama", () => {
    Bun.env.LLM_PROVIDER = "ollama";
    expect(getDefaultProviderName()).toBe("ollama");
  });

  test("returns deepseek when env is deepseek", () => {
    Bun.env.LLM_PROVIDER = "deepseek";
    expect(getDefaultProviderName()).toBe("deepseek");
  });

  test("throws for invalid env value", () => {
    Bun.env.LLM_PROVIDER = "invalid";
    expect(() => getDefaultProviderName()).toThrow("LLM_PROVIDER env required");
  });

  test("handles case insensitive env values", () => {
    Bun.env.LLM_PROVIDER = "OLLAMA";
    expect(getDefaultProviderName()).toBe("ollama");

    Bun.env.LLM_PROVIDER = "DeepSeek";
    expect(getDefaultProviderName()).toBe("deepseek");
  });
});

describe("OllamaProvider", () => {
  test("has correct name", () => {
    const provider = new OllamaProvider();
    expect(provider.name).toBe("ollama");
  });

  test("implements LLMProvider interface", () => {
    const provider = new OllamaProvider();
    expect(typeof provider.complete).toBe("function");
    expect(typeof provider.name).toBe("string");
  });
});

describe("DeepSeekProvider", () => {
  test("has correct name", () => {
    const provider = new DeepSeekProvider({ apiKey: "test-key" });
    expect(provider.name).toBe("deepseek");
  });

  test("implements LLMProvider interface", () => {
    const provider = new DeepSeekProvider({ apiKey: "test-key" });
    expect(typeof provider.complete).toBe("function");
    expect(typeof provider.name).toBe("string");
  });

  test("can be instantiated without API key (lazy validation)", () => {
    const originalKey = Bun.env.DEEPSEEK_API_KEY;
    delete Bun.env.DEEPSEEK_API_KEY;

    try {
      // Should not throw on construction - key is validated lazily
      const provider = new DeepSeekProvider();
      expect(provider.name).toBe("deepseek");
    } finally {
      if (originalKey !== undefined) {
        Bun.env.DEEPSEEK_API_KEY = originalKey;
      }
    }
  });
});
