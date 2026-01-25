import { describe, expect, test } from "bun:test";

interface WordTiming {
  word: string;
  startTime: number;
  endTime: number;
  confidence: number;
}

interface TranscriptResult {
  text: string;
  wordTimings: WordTiming[];
  confidence: number;
  durationSeconds: number;
}

// Helper to calculate duration from word timings
function calculateDuration(wordTimings: WordTiming[]): number {
  if (wordTimings.length === 0) return 0;
  const lastWord = wordTimings[wordTimings.length - 1];
  return lastWord ? lastWord.endTime : 0;
}

// Helper to build full text from word timings
function buildFullText(wordTimings: WordTiming[]): string {
  return wordTimings.map(w => w.word).join(" ");
}

describe("TranscriptResult helpers", () => {
  test("calculateDuration returns 0 for empty array", () => {
    expect(calculateDuration([])).toBe(0);
  });

  test("calculateDuration returns last word end time", () => {
    const words: WordTiming[] = [
      { word: "Hello", startTime: 0, endTime: 0.5, confidence: 0.9 },
      { word: "world", startTime: 0.5, endTime: 1.2, confidence: 0.9 },
    ];
    expect(calculateDuration(words)).toBe(1.2);
  });

  test("buildFullText joins words with spaces", () => {
    const words: WordTiming[] = [
      { word: "Hello", startTime: 0, endTime: 0.5, confidence: 0.9 },
      { word: "world", startTime: 0.5, endTime: 1.0, confidence: 0.9 },
    ];
    expect(buildFullText(words)).toBe("Hello world");
  });

  test("buildFullText returns empty string for empty array", () => {
    expect(buildFullText([])).toBe("");
  });
});

describe("WordTiming validation", () => {
  test("word timing has required fields", () => {
    const timing: WordTiming = {
      word: "test",
      startTime: 0,
      endTime: 0.5,
      confidence: 0.95,
    };

    expect(timing.word).toBe("test");
    expect(timing.startTime).toBe(0);
    expect(timing.endTime).toBe(0.5);
    expect(timing.confidence).toBe(0.95);
  });

  test("confidence is between 0 and 1", () => {
    const timing: WordTiming = {
      word: "test",
      startTime: 0,
      endTime: 0.5,
      confidence: 0.95,
    };

    expect(timing.confidence).toBeGreaterThanOrEqual(0);
    expect(timing.confidence).toBeLessThanOrEqual(1);
  });

  test("endTime is greater than startTime", () => {
    const timing: WordTiming = {
      word: "test",
      startTime: 1.5,
      endTime: 2.0,
      confidence: 0.9,
    };

    expect(timing.endTime).toBeGreaterThan(timing.startTime);
  });
});
