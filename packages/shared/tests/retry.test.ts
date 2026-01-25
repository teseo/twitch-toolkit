import { describe, expect, test, mock } from "bun:test";

// RetryableError class
class RetryableError extends Error {
  statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = "RetryableError";
    this.statusCode = statusCode;
  }
}

// withRetry function
interface RetryOptions {
  maxRetries?: number;
  initialDelayMs?: number;
  retryableStatuses?: number[];
  onRetry?: (attempt: number, error: Error) => void;
}

async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const {
    maxRetries = 3,
    initialDelayMs = 1000,
    retryableStatuses = [429, 500, 502, 503, 504],
    onRetry,
  } = options;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;

      // Only retry on RetryableError with specific status codes
      if (error instanceof RetryableError) {
        if (error.statusCode && retryableStatuses.includes(error.statusCode)) {
          if (attempt < maxRetries) {
            if (onRetry) {
              onRetry(attempt + 1, error);
            }
            await new Promise((resolve) => setTimeout(resolve, initialDelayMs * Math.pow(2, attempt)));
            continue;
          }
        }
      }

      throw error;
    }
  }

  throw lastError;
}

describe("withRetry", () => {
  test("returns result on first successful call", async () => {
    const fn = mock(() => Promise.resolve("success"));
    const result = await withRetry(fn);
    expect(result).toBe("success");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("does not retry non-retryable errors", async () => {
    const fn = mock(() => Promise.reject(new Error("non-retryable")));
    await expect(withRetry(fn)).rejects.toThrow("non-retryable");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("retries on RetryableError with 429 status", async () => {
    let attempts = 0;
    const fn = mock(() => {
      attempts++;
      if (attempts < 3) {
        return Promise.reject(new RetryableError("rate limited", 429));
      }
      return Promise.resolve("success after retry");
    });

    const result = await withRetry(fn, {
      maxRetries: 3,
      initialDelayMs: 10, // Fast for testing
    });

    expect(result).toBe("success after retry");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  test("retries on RetryableError with 500 status", async () => {
    let attempts = 0;
    const fn = mock(() => {
      attempts++;
      if (attempts < 2) {
        return Promise.reject(new RetryableError("server error", 500));
      }
      return Promise.resolve("recovered");
    });

    const result = await withRetry(fn, {
      maxRetries: 3,
      initialDelayMs: 10,
    });

    expect(result).toBe("recovered");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  test("gives up after maxRetries", async () => {
    const fn = mock(() => Promise.reject(new RetryableError("always fails", 429)));

    await expect(
      withRetry(fn, {
        maxRetries: 2,
        initialDelayMs: 10,
      })
    ).rejects.toThrow("always fails");

    expect(fn).toHaveBeenCalledTimes(3); // 1 initial + 2 retries
  });

  test("calls onRetry callback", async () => {
    const onRetry = mock(() => {});
    let attempts = 0;
    const fn = mock(() => {
      attempts++;
      if (attempts < 3) {
        return Promise.reject(new RetryableError("rate limited", 429));
      }
      return Promise.resolve("success");
    });

    await withRetry(fn, {
      maxRetries: 3,
      initialDelayMs: 10,
      onRetry,
    });

    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  test("does not retry RetryableError with non-retryable status", async () => {
    const fn = mock(() => Promise.reject(new RetryableError("bad request", 400)));

    await expect(withRetry(fn)).rejects.toThrow("bad request");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("respects custom retryableStatuses", async () => {
    let attempts = 0;
    const fn = mock(() => {
      attempts++;
      if (attempts < 2) {
        return Promise.reject(new RetryableError("custom error", 418));
      }
      return Promise.resolve("success");
    });

    const result = await withRetry(fn, {
      maxRetries: 3,
      initialDelayMs: 10,
      retryableStatuses: [418], // I'm a teapot
    });

    expect(result).toBe("success");
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("RetryableError", () => {
  test("creates error with status code", () => {
    const error = new RetryableError("test error", 429);
    expect(error.message).toBe("test error");
    expect(error.statusCode).toBe(429);
    expect(error.name).toBe("RetryableError");
  });

  test("creates error without status code", () => {
    const error = new RetryableError("test error");
    expect(error.message).toBe("test error");
    expect(error.statusCode).toBeUndefined();
  });
});
