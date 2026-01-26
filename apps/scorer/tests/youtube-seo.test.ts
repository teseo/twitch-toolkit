import { describe, expect, test } from "bun:test";
import {
  formatTimestamp,
  formatDuration,
  truncateAtWord,
  normalizeForComparison,
  pickBestName,
  getUniqueSongs,
  getUniqueArtists,
  generateChapters,
  generateSEOTitle,
  generateSEOTags,
  type DetectedSongInput,
  type UniqueSong,
} from "../src/services/youtube-seo";

describe("formatTimestamp", () => {
  test("formats seconds under a minute", () => {
    expect(formatTimestamp(45)).toBe("0:45");
  });

  test("formats minutes without hours", () => {
    expect(formatTimestamp(125)).toBe("2:05");
    expect(formatTimestamp(600)).toBe("10:00");
  });

  test("formats hours correctly", () => {
    expect(formatTimestamp(3661)).toBe("1:01:01");
    expect(formatTimestamp(7200)).toBe("2:00:00");
  });

  test("pads minutes and seconds with zeros", () => {
    expect(formatTimestamp(3605)).toBe("1:00:05");
    expect(formatTimestamp(65)).toBe("1:05");
  });

  test("handles zero", () => {
    expect(formatTimestamp(0)).toBe("0:00");
  });

  test("handles decimal seconds by flooring", () => {
    expect(formatTimestamp(65.9)).toBe("1:05");
  });
});

describe("formatDuration", () => {
  test("formats minutes only", () => {
    expect(formatDuration(300)).toBe("5 min");
    expect(formatDuration(1800)).toBe("30 min");
  });

  test("formats hours and minutes", () => {
    expect(formatDuration(3720)).toBe("1h 2min");
    expect(formatDuration(7200)).toBe("2h 0min");
  });

  test("handles zero", () => {
    expect(formatDuration(0)).toBe("0 min");
  });
});

describe("truncateAtWord", () => {
  test("returns original if under limit", () => {
    expect(truncateAtWord("hello world", 20)).toBe("hello world");
  });

  test("truncates at word boundary", () => {
    expect(truncateAtWord("hello world test", 12)).toBe("hello world");
  });

  test("truncates at newline", () => {
    expect(truncateAtWord("hello\nworld test", 12)).toBe("hello\nworld");
  });

  test("truncates without cutting if no good break point", () => {
    expect(truncateAtWord("superlongwordwithoutspaces", 10)).toBe("superlongw");
  });

  test("handles exact limit", () => {
    expect(truncateAtWord("hello", 5)).toBe("hello");
  });
});

describe("normalizeForComparison", () => {
  test("lowercases text", () => {
    expect(normalizeForComparison("HELLO")).toBe("hello");
  });

  test("trims whitespace", () => {
    expect(normalizeForComparison("  hello  ")).toBe("hello");
  });

  test("removes accents", () => {
    expect(normalizeForComparison("café")).toBe("cafe");
    expect(normalizeForComparison("Héroes")).toBe("heroes");
    expect(normalizeForComparison("Ñoño")).toBe("nono");
  });

  test("handles combined transformations", () => {
    expect(normalizeForComparison("  HÉROES Del Silencio  ")).toBe("heroes del silencio");
  });
});

describe("pickBestName", () => {
  test("prefers more uppercase letters", () => {
    expect(pickBestName("izal", "IZAL")).toBe("IZAL");
    expect(pickBestName("IZAL", "izal")).toBe("IZAL");
  });

  test("prefers longer when uppercase equal", () => {
    expect(pickBestName("ABC", "ABCD")).toBe("ABCD");
  });

  test("keeps existing when equal", () => {
    expect(pickBestName("test", "test")).toBe("test");
  });

  test("handles mixed case", () => {
    expect(pickBestName("Heroes del Silencio", "Héroes Del Silencio")).toBe("Héroes Del Silencio");
  });
});

describe("getUniqueSongs", () => {
  test("deduplicates by normalized title+artist", () => {
    const songs: DetectedSongInput[] = [
      { title: "Copacabana", artists: ["IZAL"], startTime: 100, endTime: 200, confidence: 100 },
      { title: "Copacabana", artists: ["Izal"], startTime: 150, endTime: 250, confidence: 80 },
    ];

    const result = getUniqueSongs(songs);

    expect(result).toHaveLength(1);
    expect(result[0].title).toBe("Copacabana");
    expect(result[0].artist).toBe("IZAL"); // Prefers more uppercase
    expect(result[0].startTime).toBe(100); // First occurrence
  });

  test("keeps different songs", () => {
    const songs: DetectedSongInput[] = [
      { title: "Laika", artists: ["Mecano"], startTime: 100, endTime: 200, confidence: 100 },
      { title: "Bendecida", artists: ["Héroes del Silencio"], startTime: 300, endTime: 400, confidence: 100 },
    ];

    const result = getUniqueSongs(songs);

    expect(result).toHaveLength(2);
  });

  test("sorts by startTime", () => {
    const songs: DetectedSongInput[] = [
      { title: "Song B", artists: ["Artist"], startTime: 200, endTime: 300, confidence: 100 },
      { title: "Song A", artists: ["Artist"], startTime: 100, endTime: 200, confidence: 100 },
    ];

    const result = getUniqueSongs(songs);

    expect(result[0].title).toBe("Song A");
    expect(result[1].title).toBe("Song B");
  });

  test("uses Unknown for missing artist", () => {
    const songs: DetectedSongInput[] = [
      { title: "Song", artists: [], startTime: 100, endTime: 200, confidence: 100 },
    ];

    const result = getUniqueSongs(songs);

    expect(result[0].artist).toBe("Unknown");
  });
});

describe("getUniqueArtists", () => {
  test("deduplicates by normalized name", () => {
    const songs: UniqueSong[] = [
      { title: "Song 1", artist: "IZAL", startTime: 100 },
      { title: "Song 2", artist: "Izal", startTime: 200 },
    ];

    const result = getUniqueArtists(songs);

    expect(result).toHaveLength(1);
    expect(result[0]).toBe("IZAL");
  });

  test("keeps different artists", () => {
    const songs: UniqueSong[] = [
      { title: "Song 1", artist: "Mecano", startTime: 100 },
      { title: "Song 2", artist: "IZAL", startTime: 200 },
    ];

    const result = getUniqueArtists(songs);

    expect(result).toHaveLength(2);
  });
});

describe("generateChapters", () => {
  test("generates chapters with Inicio", () => {
    const songs: UniqueSong[] = [
      { title: "Song 1", artist: "Artist 1", startTime: 60 },
      { title: "Song 2", artist: "Artist 2", startTime: 180 },
    ];

    const result = generateChapters(songs);

    expect(result).toContain("00:00 Inicio");
    expect(result).toContain("1:00 Song 1 - Artist 1");
    expect(result).toContain("3:00 Song 2 - Artist 2");
  });

  test("formats hours correctly", () => {
    const songs: UniqueSong[] = [
      { title: "Song", artist: "Artist", startTime: 3661 },
    ];

    const result = generateChapters(songs);

    expect(result).toContain("1:01:01 Song - Artist");
  });
});

describe("generateSEOTitle", () => {
  test("generates title with artists and songs", () => {
    const songs: UniqueSong[] = [
      { title: "Laika", artist: "Mecano", startTime: 100 },
      { title: "Bendecida", artist: "Héroes del Silencio", startTime: 200 },
      { title: "Copacabana", artist: "IZAL", startTime: 300 },
    ];

    const result = generateSEOTitle(songs, "", 3600);

    expect(result).toContain("Covers de");
    expect(result).toContain("temas en directo");
    expect(result.length).toBeLessThanOrEqual(100);
  });

  test("prioritizes popular artists", () => {
    const songs: UniqueSong[] = [
      { title: "Song 1", artist: "Unknown Band", startTime: 100 },
      { title: "Laika", artist: "Mecano", startTime: 200 },
    ];

    const result = generateSEOTitle(songs, "", 3600);

    expect(result).toContain("Mecano");
  });

  test("respects 100 char limit", () => {
    const songs: UniqueSong[] = Array(50).fill(null).map((_, i) => ({
      title: `Very Long Song Title Number ${i}`,
      artist: `Artist With A Very Long Name ${i}`,
      startTime: i * 100,
    }));

    const result = generateSEOTitle(songs, "", 3600);

    expect(result.length).toBeLessThanOrEqual(100);
  });

  test("does not use 'y' twice in a row", () => {
    const songs: UniqueSong[] = [
      { title: "Song", artist: "Mecano", startTime: 100 },
      { title: "Song 2", artist: "IZAL", startTime: 200 },
    ];

    const result = generateSEOTitle(songs, "", 3600);

    // Should use comma, not "y X y más"
    expect(result).not.toMatch(/y .+ y más/);
  });
});

describe("generateSEOTags", () => {
  test("includes base tags", () => {
    const songs: UniqueSong[] = [
      { title: "Song", artist: "Artist", startTime: 100 },
    ];

    const result = generateSEOTags(songs);

    expect(result).toContain("covers");
    expect(result).toContain("música en vivo");
  });

  test("includes artist tags", () => {
    const songs: UniqueSong[] = [
      { title: "Song", artist: "Mecano", startTime: 100 },
    ];

    const result = generateSEOTags(songs);

    expect(result).toContain("Mecano");
    expect(result).toContain("cover Mecano");
  });

  test("includes song tags", () => {
    const songs: UniqueSong[] = [
      { title: "Laika", artist: "Mecano", startTime: 100 },
    ];

    const result = generateSEOTags(songs);

    expect(result).toContain("Laika");
    expect(result).toContain("Laika cover");
  });

  test("respects 480 char total limit", () => {
    const songs: UniqueSong[] = Array(100).fill(null).map((_, i) => ({
      title: `Song ${i}`,
      artist: `Artist ${i}`,
      startTime: i * 100,
    }));

    const result = generateSEOTags(songs);
    const totalLength = result.reduce((sum, tag) => sum + tag.length + 1, 0);

    expect(totalLength).toBeLessThanOrEqual(481);
  });

  test("deduplicates song titles", () => {
    const songs: UniqueSong[] = [
      { title: "Same Song", artist: "Artist 1", startTime: 100 },
      { title: "Same Song", artist: "Artist 2", startTime: 200 },
    ];

    const result = generateSEOTags(songs);
    const sameSongCount = result.filter(t => t === "Same Song").length;

    expect(sameSongCount).toBe(1);
  });
});
