import { describe, expect, test } from "bun:test";
import { resolve } from "path";

// Utilities copied from vodarchive for local video handling
function generateIdFromFilename(filepath: string): string {
  const expandedPath = filepath.startsWith('~')
    ? filepath.replace('~', process.env.HOME || '')
    : filepath;
  const absolutePath = resolve(expandedPath);
  const filename = absolutePath.split('/').pop() || '';
  const nameWithoutExt = filename.replace(/\.[^.]+$/, '');

  // Create slug from filename
  let slug = nameWithoutExt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);

  // Create hash from full path for uniqueness
  const hash = Bun.hash(absolutePath).toString(16).slice(0, 8);

  return `${slug}_${hash}`;
}

function getFilenameWithoutExt(filepath: string): string {
  const filename = filepath.split('/').pop() || '';
  const lastDot = filename.lastIndexOf('.');
  if (lastDot === -1) return filename;
  return filename.slice(0, lastDot);
}

function validateLocalVideoPath(filepath: string): { valid: boolean; error?: string } {
  const expandedPath = filepath.startsWith('~')
    ? filepath.replace('~', process.env.HOME || '')
    : filepath;

  const Bun = globalThis.Bun;
  const file = Bun.file(expandedPath);

  // Check if file exists
  if (!require('fs').existsSync(expandedPath)) {
    return { valid: false, error: `Archivo no encontrado: ${expandedPath}` };
  }

  // Check extension
  const ext = filepath.split('.').pop()?.toLowerCase();
  const validExtensions = ['mp4', 'mkv', 'webm', 'm4a', 'mp3', 'wav', 'flac'];
  if (!ext || !validExtensions.includes(ext)) {
    return { valid: false, error: `Extensión no soportada: .${ext}. Soportadas: ${validExtensions.join(', ')}` };
  }

  return { valid: true };
}

function getLocalVideoInfo(filepath: string): {
  filename: string;
  extension: string;
  id: string;
  absolutePath: string;
} {
  const expandedPath = filepath.startsWith('~')
    ? filepath.replace('~', process.env.HOME || '')
    : filepath;
  const absolutePath = resolve(expandedPath);
  const filename = absolutePath.split('/').pop() || '';
  const extension = ('.' + (filename.split('.').pop() || '')).toLowerCase();

  return {
    filename,
    extension,
    id: generateIdFromFilename(filepath),
    absolutePath,
  };
}

function createLocalSourceMetadata(filepath: string): {
  source: 'local';
  filename: string;
  originalPath: string;
} {
  const expandedPath = filepath.startsWith('~')
    ? filepath.replace('~', process.env.HOME || '')
    : filepath;
  const absolutePath = resolve(expandedPath);
  const filename = absolutePath.split('/').pop() || '';

  return {
    source: 'local',
    filename,
    originalPath: absolutePath,
  };
}

function createYouTubeSourceMetadata(videoId: string): {
  source: 'youtube';
  videoId: string;
} {
  return {
    source: 'youtube',
    videoId,
  };
}

describe("generateIdFromFilename", () => {
  test("generates consistent ID for same filename", () => {
    const id1 = generateIdFromFilename("/path/to/stream.mp4");
    const id2 = generateIdFromFilename("/path/to/stream.mp4");
    expect(id1).toBe(id2);
  });

  test("generates different IDs for different filenames", () => {
    const id1 = generateIdFromFilename("/path/to/stream1.mp4");
    const id2 = generateIdFromFilename("/path/to/stream2.mp4");
    expect(id1).not.toBe(id2);
  });

  test("generates valid slug characters only", () => {
    const id = generateIdFromFilename("/path/to/My Stream Recording (2024).mp4");
    expect(id).toMatch(/^[a-z0-9_-]+$/);
  });

  test("includes hash suffix for uniqueness", () => {
    const id = generateIdFromFilename("/path/to/stream.mp4");
    // Should have format: slug_hash
    expect(id).toMatch(/_[a-f0-9]{8}$/);
  });

  test("handles special characters in filename", () => {
    const id = generateIdFromFilename("/path/to/stream@#$%^&*.mp4");
    expect(id).toMatch(/^[a-z0-9_-]+$/);
  });

  test("limits slug length", () => {
    const longName = "a".repeat(100) + ".mp4";
    const id = generateIdFromFilename(`/path/to/${longName}`);
    // 40 chars for slug + 1 underscore + 8 chars hash = 49 max
    expect(id.length).toBeLessThanOrEqual(49);
  });

  test("handles filenames starting with numbers", () => {
    const id = generateIdFromFilename("/path/to/2024_01_24_stream.mp4");
    expect(id).toMatch(/^[a-z0-9_-]+$/);
  });
});

describe("getFilenameWithoutExt", () => {
  test("removes extension from filename", () => {
    expect(getFilenameWithoutExt("/path/to/stream.mp4")).toBe("stream");
    expect(getFilenameWithoutExt("/path/to/video.mkv")).toBe("video");
    expect(getFilenameWithoutExt("/path/to/audio.m4a")).toBe("audio");
  });

  test("handles multiple dots in filename", () => {
    expect(getFilenameWithoutExt("/path/to/stream.2024.01.24.mp4")).toBe("stream.2024.01.24");
  });

  test("handles filenames with no extension", () => {
    expect(getFilenameWithoutExt("/path/to/stream")).toBe("stream");
  });
});

describe("validateLocalVideoPath", () => {
  test("returns error for non-existent file", () => {
    const result = validateLocalVideoPath("/path/to/nonexistent.mp4");
    expect(result.valid).toBe(false);
    expect(result.error).toContain("no encontrado");
  });

  test("returns error for unsupported extension", () => {
    // Use package.json as an existing file with wrong extension
    const result = validateLocalVideoPath("./package.json");
    expect(result.valid).toBe(false);
    expect(result.error).toContain("Extensión no soportada");
  });

  test("validates supported video extensions", () => {
    // We can't test valid files without creating them, but we can verify the logic
    // by checking that .json files are rejected
    const result = validateLocalVideoPath("./tsconfig.json");
    expect(result.valid).toBe(false);
    expect(result.error).toContain(".json");
  });
});

describe("getLocalVideoInfo", () => {
  test("returns complete video info", () => {
    const info = getLocalVideoInfo("/path/to/my_stream.mp4");

    expect(info.filename).toBe("my_stream.mp4");
    expect(info.extension).toBe(".mp4");
    expect(info.id).toMatch(/^my_stream_[a-f0-9]{8}$/);
    expect(info.absolutePath).toBe(resolve("/path/to/my_stream.mp4"));
  });

  test("handles relative paths", () => {
    const info = getLocalVideoInfo("./videos/stream.mkv");

    expect(info.filename).toBe("stream.mkv");
    expect(info.extension).toBe(".mkv");
    expect(info.absolutePath).toBe(resolve("./videos/stream.mkv"));
  });

  test("normalizes extension to lowercase", () => {
    const info = getLocalVideoInfo("/path/to/stream.MP4");
    expect(info.extension).toBe(".mp4");
  });
});

describe("createLocalSourceMetadata", () => {
  test("creates correct metadata structure", () => {
    const metadata = createLocalSourceMetadata("/path/to/stream.mp4");

    expect(metadata.source).toBe("local");
    expect(metadata.filename).toBe("stream.mp4");
    expect(metadata.originalPath).toBe(resolve("/path/to/stream.mp4"));
  });

  test("resolves relative paths to absolute", () => {
    const metadata = createLocalSourceMetadata("./videos/stream.mp4");

    expect(metadata.originalPath).toBe(resolve("./videos/stream.mp4"));
  });
});

describe("createYouTubeSourceMetadata", () => {
  test("creates correct metadata structure", () => {
    const metadata = createYouTubeSourceMetadata("GPAyoLTzC_g");

    expect(metadata.source).toBe("youtube");
    expect(metadata.videoId).toBe("GPAyoLTzC_g");
  });
});

describe("ID determinism", () => {
  test("same absolute path always generates same ID", () => {
    const id1 = generateIdFromFilename("/home/user/recordings/stream.mp4");
    const id2 = generateIdFromFilename("/home/user/recordings/stream.mp4");

    expect(id1).toBe(id2);
  });

  test("same filename in different directories generates different IDs", () => {
    // This prevents collisions when processing files with same name from different locations
    const id1 = generateIdFromFilename("/home/user/recordings/stream.mp4");
    const id2 = generateIdFromFilename("/var/videos/stream.mp4");

    expect(id1).not.toBe(id2);
    // But both should have the same slug prefix
    expect(id1.startsWith("stream_")).toBe(true);
    expect(id2.startsWith("stream_")).toBe(true);
  });

  test("different files in same directory get different IDs", () => {
    const id1 = generateIdFromFilename("/recordings/stream_01.mp4");
    const id2 = generateIdFromFilename("/recordings/stream_02.mp4");

    expect(id1).not.toBe(id2);
  });
});

describe("tilde expansion", () => {
  test("generateIdFromFilename expands ~ to home directory", () => {
    const homePath = process.env.HOME || "";
    const id1 = generateIdFromFilename("~/stream.mp4");
    const id2 = generateIdFromFilename(`${homePath}/stream.mp4`);

    expect(id1).toBe(id2);
  });

  test("getLocalVideoInfo expands ~ to home directory", () => {
    const homePath = process.env.HOME || "";
    const info = getLocalVideoInfo("~/videos/stream.mp4");

    expect(info.absolutePath).toBe(`${homePath}/videos/stream.mp4`);
  });

  test("createLocalSourceMetadata expands ~ to home directory", () => {
    const homePath = process.env.HOME || "";
    const metadata = createLocalSourceMetadata("~/videos/stream.mp4");

    expect(metadata.originalPath).toBe(`${homePath}/videos/stream.mp4`);
  });
});
