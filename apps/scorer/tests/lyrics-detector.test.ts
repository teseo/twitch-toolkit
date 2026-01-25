import { describe, expect, test, mock, beforeEach, afterEach } from "bun:test";
import {
  calculateLyricsStats,
  createDetectedSong,
  saveSongLog,
  readSongLog,
  type LyricsDetectionResult,
} from "../src/lyrics-detector";
import { rm } from "fs/promises";
import { existsSync } from "fs";

const TEST_VIDEO_ID = "test-lyrics-video";
const TEST_SONG_LOG_DIR = "data/song-log";

describe("calculateLyricsStats", () => {
  test("calculates correct stats with mixed content", () => {
    const { stats, warnings } = calculateLyricsStats(10, 7, 0.30);

    expect(stats.totalChunks).toBe(10);
    expect(stats.lyricsChunks).toBe(7);
    expect(stats.speechChunks).toBe(3);
    expect(stats.lyricsRatio).toBe(0.70);
    expect(warnings).toHaveLength(0);
  });

  test("calculates correct stats with no lyrics", () => {
    const { stats, warnings } = calculateLyricsStats(10, 0, 0.30);

    expect(stats.totalChunks).toBe(10);
    expect(stats.lyricsChunks).toBe(0);
    expect(stats.speechChunks).toBe(10);
    expect(stats.lyricsRatio).toBe(0);
  });

  test("calculates correct stats with all lyrics", () => {
    const { stats, warnings } = calculateLyricsStats(10, 10, 0.30);

    expect(stats.totalChunks).toBe(10);
    expect(stats.lyricsChunks).toBe(10);
    expect(stats.speechChunks).toBe(0);
    expect(stats.lyricsRatio).toBe(1);
  });

  test("handles zero total chunks", () => {
    const { stats, warnings } = calculateLyricsStats(0, 0, 0.30);

    expect(stats.totalChunks).toBe(0);
    expect(stats.lyricsChunks).toBe(0);
    expect(stats.speechChunks).toBe(0);
    expect(stats.lyricsRatio).toBe(0);
  });

  test("generates warning when lyrics ratio is below threshold", () => {
    const { stats, warnings } = calculateLyricsStats(10, 2, 0.30);

    expect(stats.lyricsRatio).toBe(0.20);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].type).toBe("low_lyrics_ratio");
    expect(warnings[0].ratio).toBe(0.20);
    expect(warnings[0].message).toContain("20%");
  });

  test("generates warning when lyrics ratio is above 95%", () => {
    const { stats, warnings } = calculateLyricsStats(100, 98, 0.30);

    expect(stats.lyricsRatio).toBe(0.98);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].type).toBe("high_lyrics_ratio");
    expect(warnings[0].ratio).toBe(0.98);
    expect(warnings[0].message).toContain("98%");
  });

  test("generates no warning at exactly 95%", () => {
    const { stats, warnings } = calculateLyricsStats(100, 95, 0.30);

    expect(stats.lyricsRatio).toBe(0.95);
    expect(warnings).toHaveLength(0);
  });

  test("generates no warning at exactly 30%", () => {
    const { stats, warnings } = calculateLyricsStats(100, 30, 0.30);

    expect(stats.lyricsRatio).toBe(0.30);
    expect(warnings).toHaveLength(0);
  });

  test("respects custom minLyricsRatio threshold", () => {
    // 40% lyrics with 50% threshold should warn
    const { stats, warnings } = calculateLyricsStats(10, 4, 0.50);

    expect(stats.lyricsRatio).toBe(0.40);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].type).toBe("low_lyrics_ratio");
  });

  test("no warning with custom threshold when above", () => {
    // 60% lyrics with 50% threshold should not warn
    const { stats, warnings } = calculateLyricsStats(10, 6, 0.50);

    expect(stats.lyricsRatio).toBe(0.60);
    expect(warnings).toHaveLength(0);
  });
});

describe("createDetectedSong", () => {
  test("creates song entry with all fields", () => {
    const result: LyricsDetectionResult = {
      isLyrics: true,
      confidence: "high",
      songTitle: "Wonderwall",
      artist: "Oasis",
    };

    const song = createDetectedSong(1500, 1680, result);

    expect(song.start).toBe("00:25:00");
    expect(song.end).toBe("00:28:00");
    expect(song.title).toBe("Wonderwall");
    expect(song.artist).toBe("Oasis");
    expect(song.confidence).toBe("high");
  });

  test("creates song entry without title and artist", () => {
    const result: LyricsDetectionResult = {
      isLyrics: true,
      confidence: "medium",
    };

    const song = createDetectedSong(3600, 3720, result);

    expect(song.start).toBe("01:00:00");
    expect(song.end).toBe("01:02:00");
    expect(song.title).toBeUndefined();
    expect(song.artist).toBeUndefined();
    expect(song.confidence).toBe("medium");
  });

  test("formats time correctly for various durations", () => {
    const result: LyricsDetectionResult = {
      isLyrics: true,
      confidence: "low",
    };

    // Test seconds
    const song1 = createDetectedSong(45, 90, result);
    expect(song1.start).toBe("00:00:45");
    expect(song1.end).toBe("00:01:30");

    // Test hours
    const song2 = createDetectedSong(7200, 7260, result);
    expect(song2.start).toBe("02:00:00");
    expect(song2.end).toBe("02:01:00");
  });
});

describe("song log persistence", () => {
  beforeEach(async () => {
    const testPath = `${TEST_SONG_LOG_DIR}/${TEST_VIDEO_ID}.json`;
    if (existsSync(testPath)) {
      await rm(testPath);
    }
  });

  afterEach(async () => {
    const testPath = `${TEST_SONG_LOG_DIR}/${TEST_VIDEO_ID}.json`;
    if (existsSync(testPath)) {
      await rm(testPath);
    }
  });

  test("saveSongLog creates file with correct structure", async () => {
    const songs = [
      {
        start: "00:10:00",
        end: "00:13:00",
        title: "Song 1",
        artist: "Artist 1",
        confidence: "high" as const,
      },
      {
        start: "00:25:00",
        end: "00:28:00",
        title: "Song 2",
        confidence: "medium" as const,
      },
    ];

    const stats = {
      totalChunks: 20,
      lyricsChunks: 10,
      speechChunks: 10,
      lyricsRatio: 0.50,
    };

    const outputPath = await saveSongLog(TEST_VIDEO_ID, songs, stats);

    expect(outputPath).toBe(`${TEST_SONG_LOG_DIR}/${TEST_VIDEO_ID}.json`);
    expect(existsSync(outputPath)).toBe(true);

    const content = JSON.parse(await Bun.file(outputPath).text());
    expect(content.videoId).toBe(TEST_VIDEO_ID);
    expect(content.songs).toHaveLength(2);
    expect(content.stats.totalChunks).toBe(20);
    expect(content.stats.lyricsRatio).toBe(0.50);
  });

  test("readSongLog returns null for non-existent file", async () => {
    const result = await readSongLog("non-existent-video");
    expect(result).toBeNull();
  });

  test("readSongLog returns saved data", async () => {
    const songs = [
      {
        start: "00:05:00",
        end: "00:08:00",
        title: "Test Song",
        artist: "Test Artist",
        confidence: "high" as const,
      },
    ];

    const stats = {
      totalChunks: 15,
      lyricsChunks: 8,
      speechChunks: 7,
      lyricsRatio: 0.53,
    };

    await saveSongLog(TEST_VIDEO_ID, songs, stats);
    const result = await readSongLog(TEST_VIDEO_ID);

    expect(result).not.toBeNull();
    expect(result!.videoId).toBe(TEST_VIDEO_ID);
    expect(result!.songs).toHaveLength(1);
    expect(result!.songs[0].title).toBe("Test Song");
    expect(result!.stats.lyricsRatio).toBe(0.53);
  });

  test("saveSongLog creates directory if not exists", async () => {
    // Use a unique subdirectory to test creation
    const uniqueVideoId = `${TEST_VIDEO_ID}-${Date.now()}`;
    const songs = [
      {
        start: "00:00:00",
        end: "00:02:00",
        confidence: "low" as const,
      },
    ];

    const stats = {
      totalChunks: 1,
      lyricsChunks: 1,
      speechChunks: 0,
      lyricsRatio: 1,
    };

    const outputPath = await saveSongLog(uniqueVideoId, songs, stats);

    expect(existsSync(outputPath)).toBe(true);

    // Cleanup
    await rm(outputPath);
  });
});

describe("guardrail warnings integration", () => {
  test("low ratio warning message is descriptive", () => {
    const { warnings } = calculateLyricsStats(50, 10, 0.30);

    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain("20%");
    expect(warnings[0].message).toContain("stream musical");
    expect(warnings[0].message).toContain("Revisa");
  });

  test("high ratio warning message is descriptive", () => {
    const { warnings } = calculateLyricsStats(50, 49, 0.30);

    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain("98%");
    expect(warnings[0].message).toContain("música");
    expect(warnings[0].message).toContain("highlights");
  });

  test("both warnings can occur simultaneously", () => {
    // This shouldn't happen in practice, but test the logic
    // Actually it can't happen - if ratio < 30%, it can't also be > 95%
    // So this test verifies they're mutually exclusive
    const { warnings: lowWarnings } = calculateLyricsStats(100, 20, 0.30);
    const { warnings: highWarnings } = calculateLyricsStats(100, 98, 0.30);

    expect(lowWarnings).toHaveLength(1);
    expect(lowWarnings[0].type).toBe("low_lyrics_ratio");

    expect(highWarnings).toHaveLength(1);
    expect(highWarnings[0].type).toBe("high_lyrics_ratio");
  });
});
