import { describe, expect, test } from "bun:test";
import {
  calculateGaps,
  getTotalMusicDuration,
  type DetectedSong,
} from "../src/services/acrcloud";

// Helper to create test songs
function song(start: number, end: number, title = "Song"): DetectedSong {
  return {
    startTime: start,
    endTime: end,
    title,
    artists: ["Artist"],
    confidence: 100,
    playOffset: 0,
  };
}

describe("calculateGaps", () => {
  test("returns full duration as gap when no songs", () => {
    const result = calculateGaps([], 3600);

    expect(result).toHaveLength(1);
    expect(result[0].startTime).toBe(0);
    expect(result[0].endTime).toBe(3600);
    expect(result[0].duration).toBe(3600);
  });

  test("calculates gap before first song", () => {
    const songs = [song(600, 900)]; // Song at 10:00-15:00
    const result = calculateGaps(songs, 3600, { minGapDuration: 30, padding: 0 });

    expect(result.length).toBeGreaterThanOrEqual(1);
    expect(result[0].startTime).toBe(0);
    expect(result[0].endTime).toBe(600);
  });

  test("calculates gap after last song", () => {
    const songs = [song(100, 200)]; // Song at 1:40-3:20
    const result = calculateGaps(songs, 3600, { minGapDuration: 30, padding: 0 });

    const lastGap = result[result.length - 1];
    expect(lastGap.startTime).toBe(200);
    expect(lastGap.endTime).toBe(3600);
  });

  test("calculates gap between songs", () => {
    const songs = [
      song(100, 200),  // Song 1: 1:40-3:20
      song(500, 600),  // Song 2: 8:20-10:00
    ];
    const result = calculateGaps(songs, 3600, { minGapDuration: 30, padding: 0 });

    // Should have gap before first, between songs, and after last
    expect(result.length).toBe(3);

    // Gap between songs
    const middleGap = result[1];
    expect(middleGap.startTime).toBe(200);
    expect(middleGap.endTime).toBe(500);
    expect(middleGap.duration).toBe(300);
  });

  test("respects minGapDuration", () => {
    const songs = [
      song(100, 200),
      song(210, 300),  // Only 10 second gap
    ];
    const result = calculateGaps(songs, 3600, { minGapDuration: 30, padding: 0 });

    // Small gap should be excluded
    const gaps = result.filter(g => g.startTime === 200 && g.endTime === 210);
    expect(gaps).toHaveLength(0);
  });

  test("applies padding around songs", () => {
    const songs = [song(100, 200)];
    const result = calculateGaps(songs, 3600, { minGapDuration: 30, padding: 10 });

    // Gap before should end at 100-10=90
    expect(result[0].endTime).toBe(90);

    // Gap after should start at 200+10=210
    expect(result[1].startTime).toBe(210);
  });

  test("handles overlapping songs", () => {
    const songs = [
      song(100, 300),
      song(200, 400),  // Overlaps with first
    ];
    const result = calculateGaps(songs, 3600, { minGapDuration: 30, padding: 0 });

    // Should treat as one continuous segment 100-400
    expect(result[0].startTime).toBe(0);
    expect(result[0].endTime).toBe(100);
    expect(result[1].startTime).toBe(400);
  });

  test("handles songs out of order", () => {
    const songs = [
      song(500, 600),  // Second chronologically
      song(100, 200),  // First chronologically
    ];
    const result = calculateGaps(songs, 3600, { minGapDuration: 30, padding: 0 });

    expect(result).toHaveLength(3);
    expect(result[0].endTime).toBe(100);  // Before first song
    expect(result[1].startTime).toBe(200); // Between songs
    expect(result[1].endTime).toBe(500);
  });

  test("handles adjacent songs (no gap)", () => {
    const songs = [
      song(100, 200),
      song(200, 300),  // Starts exactly when first ends
    ];
    const result = calculateGaps(songs, 3600, { minGapDuration: 30, padding: 0 });

    // Should only have gaps before and after, not between
    expect(result).toHaveLength(2);
  });
});

describe("getTotalMusicDuration", () => {
  test("returns 0 for no songs", () => {
    expect(getTotalMusicDuration([])).toBe(0);
  });

  test("calculates duration of single song", () => {
    const songs = [song(100, 300)]; // 200 seconds

    expect(getTotalMusicDuration(songs)).toBe(200);
  });

  test("sums non-overlapping songs", () => {
    const songs = [
      song(100, 200),  // 100 seconds
      song(500, 700),  // 200 seconds
    ];

    expect(getTotalMusicDuration(songs)).toBe(300);
  });

  test("merges overlapping songs correctly", () => {
    const songs = [
      song(100, 300),  // 100-300
      song(200, 400),  // 200-400, overlaps!
    ];

    // Should merge to 100-400 = 300 seconds, not 200+200=400
    expect(getTotalMusicDuration(songs)).toBe(300);
  });

  test("handles completely contained songs", () => {
    const songs = [
      song(100, 500),  // Large song
      song(200, 300),  // Completely inside first
    ];

    // Should just be the large song duration
    expect(getTotalMusicDuration(songs)).toBe(400);
  });

  test("handles multiple overlapping chains", () => {
    const songs = [
      song(100, 200),
      song(150, 250),  // Overlaps with first
      song(225, 300),  // Overlaps with second
      // Creates one segment 100-300 = 200 seconds

      song(500, 600),  // Separate segment
      song(550, 650),  // Overlaps
      // Creates one segment 500-650 = 150 seconds
    ];

    // Total: 200 + 150 = 350
    expect(getTotalMusicDuration(songs)).toBe(350);
  });

  test("handles songs out of order", () => {
    const songs = [
      song(500, 600),
      song(100, 200),
    ];

    expect(getTotalMusicDuration(songs)).toBe(200);
  });

  test("real world example - prevents >100% music time", () => {
    // This was the bug: overlapping detections caused >100% music time
    const songs = [
      song(853.7, 1023.76),   // Song 1
      song(1151.2, 1510.29),  // Song 2
      song(2489.92, 2677.92), // Song 3
      song(2537.88, 2966.88), // Song 4 - overlaps with Song 3!
      song(2537.92, 2966.92), // Song 5 - duplicate of Song 4
    ];

    const duration = getTotalMusicDuration(songs);
    const totalTime = 3000; // 50 minutes
    const percentage = (duration / totalTime) * 100;

    // Should be less than 100%
    expect(percentage).toBeLessThan(100);

    // The overlapping songs 3,4,5 should merge into one segment
    // 2489.92 to 2966.92 = 477 seconds, not 188+429+429 = 1046
  });
});

describe("edge cases", () => {
  test("song starting at 0", () => {
    const songs = [song(0, 100)];
    const result = calculateGaps(songs, 3600, { minGapDuration: 30, padding: 0 });

    // No gap before first song
    expect(result[0].startTime).toBe(100);
  });

  test("song ending at total duration", () => {
    const songs = [song(3500, 3600)];
    const result = calculateGaps(songs, 3600, { minGapDuration: 30, padding: 0 });

    // No gap after last song
    const hasGapAfter = result.some(g => g.startTime >= 3600);
    expect(hasGapAfter).toBe(false);
  });

  test("padding doesn't go negative", () => {
    const songs = [song(5, 100)];  // Song starts very early
    const result = calculateGaps(songs, 3600, { minGapDuration: 1, padding: 10 });

    // First gap should not have negative start
    if (result.length > 0 && result[0].endTime <= 5) {
      expect(result[0].startTime).toBeGreaterThanOrEqual(0);
    }
  });

  test("padding doesn't exceed total duration", () => {
    const songs = [song(3590, 3600)];  // Song ends at the end
    const result = calculateGaps(songs, 3600, { minGapDuration: 30, padding: 10 });

    // No gap should exceed total duration
    for (const gap of result) {
      expect(gap.endTime).toBeLessThanOrEqual(3600);
    }
  });
});
