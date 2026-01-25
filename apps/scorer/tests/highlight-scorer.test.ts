import { describe, expect, test } from "bun:test";

// Test utilities extracted from highlight-scorer
function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

interface WordTiming {
  word: string;
  startTime: number;
  endTime: number;
  confidence: number;
}

interface TranscriptChunk {
  text: string;
  startTime: number;
  endTime: number;
  wordCount: number;
}

function groupWordsIntoChunks(wordTimings: WordTiming[], chunkMinutes: number): TranscriptChunk[] {
  if (wordTimings.length === 0) return [];

  const chunks: TranscriptChunk[] = [];
  const chunkSeconds = chunkMinutes * 60;

  let currentChunk: { words: string[]; startTime: number; endTime: number } = {
    words: [],
    startTime: wordTimings[0].startTime,
    endTime: wordTimings[0].endTime,
  };
  let chunkStartTime = wordTimings[0].startTime;

  for (const wt of wordTimings) {
    if (wt.startTime - chunkStartTime >= chunkSeconds && currentChunk.words.length > 0) {
      chunks.push({
        text: currentChunk.words.join(" "),
        startTime: currentChunk.startTime,
        endTime: currentChunk.endTime,
        wordCount: currentChunk.words.length,
      });

      currentChunk = {
        words: [wt.word],
        startTime: wt.startTime,
        endTime: wt.endTime,
      };
      chunkStartTime = wt.startTime;
    } else {
      currentChunk.words.push(wt.word);
      currentChunk.endTime = wt.endTime;
    }
  }

  if (currentChunk.words.length > 0) {
    chunks.push({
      text: currentChunk.words.join(" "),
      startTime: currentChunk.startTime,
      endTime: currentChunk.endTime,
      wordCount: currentChunk.words.length,
    });
  }

  return chunks;
}

describe("formatTime", () => {
  test("formats 0 seconds", () => {
    expect(formatTime(0)).toBe("00:00:00");
  });

  test("formats seconds only", () => {
    expect(formatTime(45)).toBe("00:00:45");
  });

  test("formats minutes and seconds", () => {
    expect(formatTime(125)).toBe("00:02:05");
  });

  test("formats hours, minutes, seconds", () => {
    expect(formatTime(3725)).toBe("01:02:05");
  });

  test("formats large hours", () => {
    expect(formatTime(36000)).toBe("10:00:00");
  });
});

describe("groupWordsIntoChunks", () => {
  test("returns empty array for empty input", () => {
    expect(groupWordsIntoChunks([], 2)).toEqual([]);
  });

  test("groups words within same chunk", () => {
    const words: WordTiming[] = [
      { word: "Hello", startTime: 0, endTime: 0.5, confidence: 0.9 },
      { word: "world", startTime: 0.5, endTime: 1.0, confidence: 0.9 },
    ];
    const chunks = groupWordsIntoChunks(words, 2);

    expect(chunks).toHaveLength(1);
    expect(chunks[0].text).toBe("Hello world");
    expect(chunks[0].wordCount).toBe(2);
  });

  test("splits into multiple chunks by time", () => {
    const words: WordTiming[] = [
      { word: "First", startTime: 0, endTime: 0.5, confidence: 0.9 },
      { word: "chunk", startTime: 0.5, endTime: 1.0, confidence: 0.9 },
      { word: "Second", startTime: 120, endTime: 120.5, confidence: 0.9 },
      { word: "chunk", startTime: 120.5, endTime: 121.0, confidence: 0.9 },
    ];
    const chunks = groupWordsIntoChunks(words, 2); // 2 minute chunks

    expect(chunks).toHaveLength(2);
    expect(chunks[0].text).toBe("First chunk");
    expect(chunks[1].text).toBe("Second chunk");
  });

  test("respects chunk duration", () => {
    const words: WordTiming[] = [
      { word: "A", startTime: 0, endTime: 0.5, confidence: 0.9 },
      { word: "B", startTime: 30, endTime: 30.5, confidence: 0.9 },
      { word: "C", startTime: 60, endTime: 60.5, confidence: 0.9 },
      { word: "D", startTime: 90, endTime: 90.5, confidence: 0.9 },
    ];
    const chunks = groupWordsIntoChunks(words, 1); // 1 minute chunks

    expect(chunks).toHaveLength(2);
    expect(chunks[0].text).toBe("A B");
    expect(chunks[1].text).toBe("C D");
  });
});
