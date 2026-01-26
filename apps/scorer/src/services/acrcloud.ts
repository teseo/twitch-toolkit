// ACRCloud music recognition service
// Docs: https://docs.acrcloud.com/reference/identification-api

import { createHmac } from 'crypto';
import { spawn } from 'child_process';
import { existsSync, readFileSync, readdirSync, statSync, unlinkSync, mkdirSync } from 'fs';
import { basename, join } from 'path';
import { getAudioVolume } from './audio-utils';

// ACRCloud configuration
const DEFAULT_HOST = 'identify-eu-west-1.acrcloud.com';
const SEGMENT_DURATION = 20; // seconds - ACRCloud recommends 10-20s
const TEMP_DIR = 'data/acrcloud-temp';
const SONG_DETECTION_DIR = 'data/song-detection';

// Song cache for known songs (built from previous detections)
interface SongCacheEntry {
  durationSeconds: number;
  timesDetected: number;
}

type SongCache = Map<string, SongCacheEntry>;

/**
 * Build song cache from existing detection files
 */
export function loadSongCache(): SongCache {
  const cache: SongCache = new Map();

  if (!existsSync(SONG_DETECTION_DIR)) {
    return cache;
  }

  const files = readdirSync(SONG_DETECTION_DIR).filter(f => f.endsWith('.json'));

  for (const file of files) {
    try {
      const data = JSON.parse(readFileSync(join(SONG_DETECTION_DIR, file), 'utf-8'));
      for (const song of data.songs || []) {
        const key = normalizeSongKey(song.title, song.artists);
        const duration = song.endTime - song.startTime;

        const existing = cache.get(key);
        if (!existing || duration > existing.durationSeconds) {
          cache.set(key, {
            durationSeconds: duration,
            timesDetected: (existing?.timesDetected || 0) + 1,
          });
        }
      }
    } catch {
      // Skip invalid files
    }
  }

  return cache;
}

/**
 * Normalize song key for cache lookup
 */
function normalizeSongKey(title: string, artists: string[]): string {
  return `${title}|${artists.join(',')}`.toLowerCase().trim();
}

export interface ACRCloudConfig {
  accessKey: string;
  secretKey: string;
  host?: string;
}

export interface ACRCloudMatch {
  title: string;
  artists: string[];
  album?: string;
  releaseDate?: string;
  label?: string;
  durationMs?: number;
  genres?: string[];
  externalIds?: {
    isrc?: string;
    upc?: string;
  };
  externalMetadata?: {
    spotify?: { trackId: string };
    youtube?: { videoId: string };
    deezer?: { trackId: string };
  };
  score: number;
  playOffsetMs: number;
}

export interface ACRCloudResult {
  status: {
    code: number;
    msg: string;
  };
  match?: ACRCloudMatch;
  raw?: unknown;
}

export interface DetectedSong {
  startTime: number;  // seconds from start of audio
  endTime: number;    // estimated end time (start + detected offset + duration)
  title: string;
  artists: string[];
  confidence: number;
  playOffset: number; // how far into the song we detected
  isUnknown?: boolean; // true if music detected but not recognized
}

export interface SongGap {
  startTime: number;
  endTime: number;
  duration: number;
}

/**
 * Sign ACRCloud request using HMAC-SHA1
 */
function signRequest(
  secretKey: string,
  accessKey: string,
  timestamp: number
): string {
  const stringToSign = `POST\n/v1/identify\n${accessKey}\naudio\n1\n${timestamp}`;
  return createHmac('sha1', secretKey)
    .update(stringToSign)
    .digest('base64');
}

/**
 * Extract audio segment to temp file using ffmpeg
 */
async function extractSegment(
  audioPath: string,
  startTime: number,
  duration: number = SEGMENT_DURATION
): Promise<string> {
  // Ensure temp directory exists
  if (!existsSync(TEMP_DIR)) {
    mkdirSync(TEMP_DIR, { recursive: true });
  }

  const audioName = basename(audioPath).replace(/\.[^.]+$/, '');
  const segmentPath = join(TEMP_DIR, `${audioName}_${startTime.toFixed(0)}.mp3`);

  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-ss', startTime.toString(),
      '-i', audioPath,
      '-t', duration.toString(),
      '-ar', '44100',
      '-ac', '1',
      '-b:a', '128k',
      segmentPath,
    ];

    const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'pipe', 'pipe'] });

    let stderr = '';
    proc.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      if (code === 0 && existsSync(segmentPath)) {
        resolve(segmentPath);
      } else {
        reject(new Error(`ffmpeg failed: ${stderr.slice(-200)}`));
      }
    });

    proc.on('error', reject);
  });
}

/**
 * Identify audio using ACRCloud API
 */
export async function identifyAudio(
  audioPath: string,
  config: ACRCloudConfig
): Promise<ACRCloudResult> {
  const host = config.host || DEFAULT_HOST;
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signRequest(config.secretKey, config.accessKey, timestamp);

  const fileBuffer = readFileSync(audioPath);
  const fileSize = statSync(audioPath).size;

  // Build form data manually for fetch
  const formData = new FormData();
  formData.append('access_key', config.accessKey);
  formData.append('data_type', 'audio');
  formData.append('signature_version', '1');
  formData.append('signature', signature);
  formData.append('timestamp', timestamp.toString());
  formData.append('sample_bytes', fileSize.toString());
  formData.append('sample', new Blob([fileBuffer]), basename(audioPath));

  const response = await fetch(`https://${host}/v1/identify`, {
    method: 'POST',
    body: formData,
  });

  const result = await response.json();

  // Parse response
  if (result.status?.code === 0 && result.metadata?.music?.[0]) {
    const music = result.metadata.music[0];
    return {
      status: result.status,
      match: {
        title: music.title,
        artists: music.artists?.map((a: { name: string }) => a.name) || [],
        album: music.album?.name,
        releaseDate: music.release_date,
        label: music.label,
        durationMs: music.duration_ms,
        genres: music.genres?.map((g: { name: string }) => g.name),
        externalIds: {
          isrc: music.external_ids?.isrc,
          upc: music.external_ids?.upc,
        },
        externalMetadata: {
          spotify: music.external_metadata?.spotify?.track?.id
            ? { trackId: music.external_metadata.spotify.track.id }
            : undefined,
          youtube: music.external_metadata?.youtube?.vid
            ? { videoId: music.external_metadata.youtube.vid }
            : undefined,
          deezer: music.external_metadata?.deezer?.track?.id
            ? { trackId: music.external_metadata.deezer.track.id }
            : undefined,
        },
        score: music.score,
        playOffsetMs: music.play_offset_ms || 0,
      },
      raw: result,
    };
  }

  return {
    status: result.status || { code: -1, msg: 'Unknown error' },
    raw: result,
  };
}

/**
 * Scan audio file for songs by sampling at regular intervals
 */
export async function detectSongs(
  audioPath: string,
  config: ACRCloudConfig,
  options: {
    scanInterval?: number;     // seconds between samples (default: 30)
    skipSeconds?: number;      // skip first N seconds (intro music) (default: 0)
    volumeThreshold?: number;  // minimum volume in dB to query ACRCloud (default: -20)
    minSongGap?: number;       // minimum gap to consider songs separate (default: 60)
    useCache?: boolean;        // use song cache to skip known songs (default: true)
    verbose?: boolean;
    onProgress?: (current: number, total: number) => void;
  } = {}
): Promise<DetectedSong[]> {
  const scanInterval = options.scanInterval || 30;
  const skipSeconds = options.skipSeconds || 0;
  const volumeThreshold = options.volumeThreshold ?? -25;
  const minSongGap = options.minSongGap || 30; // 30s to avoid merging different songs
  const useCache = options.useCache !== false;

  // Load song cache from previous detections
  const songCache = useCache ? loadSongCache() : new Map();

  // Get audio duration
  const duration = await getAudioDuration(audioPath);
  const effectiveStart = Math.min(skipSeconds, duration);
  const effectiveDuration = duration - effectiveStart;
  const totalScans = Math.ceil(effectiveDuration / scanInterval);

  if (options.verbose) {
    console.log(`Scanning ${formatTime(effectiveDuration)} audio with ${totalScans} samples`);
    if (skipSeconds > 0) {
      console.log(`Skipping first ${formatTime(skipSeconds)} (intro)`);
    }
    console.log(`Volume threshold: ${volumeThreshold} dB (quieter = background music, skip)`);
    if (useCache && songCache.size > 0) {
      console.log(`Song cache: ${songCache.size} known songs`);
    }
  }

  const detections: Array<{
    time: number;
    match: ACRCloudMatch;
    isUnknown?: boolean;
  }> = [];

  // Progress indicator
  const spinnerFrames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  let frameIndex = 0;
  let skippedLowVolume = 0;
  let skippedCached = 0;
  let apiCalls = 0;

  let currentTime = effectiveStart;

  while (currentTime < duration) {
    const i = Math.floor((currentTime - effectiveStart) / scanInterval);

    // Progress update
    if (!options.verbose) {
      const percent = Math.round((currentTime / duration) * 100);
      const spinner = spinnerFrames[frameIndex % spinnerFrames.length];
      process.stdout.write(`\r  ${spinner} Scanning... ${percent}% (${formatTime(currentTime)}) [${apiCalls} API calls]`);
      frameIndex++;
    }

    options.onProgress?.(i + 1, totalScans);

    try {
      // Check volume BEFORE calling ACRCloud (save API calls on background music)
      const volumeInfo = await getAudioVolume(audioPath, currentTime, SEGMENT_DURATION);

      if (volumeInfo.meanVolume < volumeThreshold) {
        // Too quiet - likely background music, skip ACRCloud
        skippedLowVolume++;
        if (options.verbose) {
          console.log(`  ${formatTime(currentTime)} ⏭️  Skip (${volumeInfo.meanVolume.toFixed(1)} dB < ${volumeThreshold} dB)`);
        }
        currentTime += scanInterval;
        continue;
      }

      // Extract segment
      const segmentPath = await extractSegment(audioPath, currentTime, SEGMENT_DURATION);

      // Identify
      apiCalls++;
      const result = await identifyAudio(segmentPath, config);

      // Clean up temp file
      try { unlinkSync(segmentPath); } catch {}

      if (result.match) {
        const cacheKey = normalizeSongKey(result.match.title, result.match.artists);
        const cached = songCache.get(cacheKey);

        // Determine song duration
        let songDuration: number;
        if (cached) {
          // Use cached duration (more accurate from previous full detection)
          songDuration = cached.durationSeconds;
          skippedCached++;
          if (options.verbose) {
            console.log(`  ${formatTime(currentTime)} 🎵 ${result.match.title} - ${result.match.artists.join(', ')} [CACHED: ${Math.round(songDuration)}s]`);
          }
        } else {
          // Use ACRCloud duration or estimate
          songDuration = result.match.durationMs
            ? result.match.durationMs / 1000
            : scanInterval * 2;
          if (options.verbose) {
            console.log(`  ${formatTime(currentTime)} 🎵 ${result.match.title} - ${result.match.artists.join(', ')} (${volumeInfo.meanVolume.toFixed(1)} dB)`);
          }
        }

        detections.push({
          time: currentTime,
          match: result.match,
        });

        // Skip ahead by remaining song duration
        const playOffset = result.match.playOffsetMs / 1000;
        const remainingDuration = songDuration - playOffset;
        const skipAhead = Math.max(scanInterval, remainingDuration - 10); // Leave 10s buffer

        currentTime += skipAhead;
        continue;
      } else {
        // No match but volume is high = unknown/unpublished song
        if (options.verbose) {
          console.log(`  ${formatTime(currentTime)} ❓ Unknown song (music detected but not recognized)`);
        }
        detections.push({
          time: currentTime,
          match: {
            title: 'Canción desconocida',
            artists: ['Desconocido'],
            score: 0,
            playOffsetMs: 0,
          },
          isUnknown: true,
        });
      }
    } catch (error) {
      if (options.verbose) {
        console.log(`  ${formatTime(currentTime)} ❌ Error: ${error}`);
      }
    }

    currentTime += scanInterval;
  }

  if (options.verbose) {
    if (skippedLowVolume > 0) {
      console.log(`\nSkipped ${skippedLowVolume} low-volume segments (background music)`);
    }
    if (skippedCached > 0) {
      console.log(`Used cache for ${skippedCached} known songs`);
    }
    console.log(`ACRCloud API calls: ${apiCalls}`);
  }

  // Clear progress line
  if (!options.verbose) {
    process.stdout.write('\r' + ' '.repeat(60) + '\r');
  }

  // Merge consecutive detections of the same song
  const songs = mergeSongDetections(detections, scanInterval, minSongGap);

  return songs;
}

/**
 * Merge consecutive detections of the same song into single entries
 */
function mergeSongDetections(
  detections: Array<{ time: number; match: ACRCloudMatch; isUnknown?: boolean }>,
  scanInterval: number,
  minSongGap: number
): DetectedSong[] {
  if (detections.length === 0) return [];

  const songs: DetectedSong[] = [];
  let currentSong: DetectedSong | null = null;

  for (const detection of detections) {
    const songKey = `${detection.match.title}|${detection.match.artists.join(',')}`;

    if (currentSong) {
      const currentKey = `${currentSong.title}|${currentSong.artists.join(',')}`;
      const gap = detection.time - currentSong.endTime;

      // Same song and within acceptable gap - extend it
      if (songKey === currentKey && gap < minSongGap) {
        // Extend end time
        const songDuration = detection.match.durationMs
          ? detection.match.durationMs / 1000
          : scanInterval * 2;
        currentSong.endTime = Math.max(
          currentSong.endTime,
          detection.time + songDuration - (detection.match.playOffsetMs / 1000)
        );
      } else {
        // Different song or too big a gap - save current and start new
        songs.push(currentSong);
        currentSong = null;
      }
    }

    if (!currentSong) {
      // Start new song
      const songDuration = detection.match.durationMs
        ? detection.match.durationMs / 1000
        : scanInterval * 2;
      const playOffset = detection.match.playOffsetMs / 1000;

      currentSong = {
        startTime: Math.max(0, detection.time - playOffset),
        endTime: detection.time + songDuration - playOffset,
        title: detection.match.title,
        artists: detection.match.artists,
        confidence: detection.match.score,
        playOffset: playOffset,
        isUnknown: detection.isUnknown,
      };
    }
  }

  // Don't forget the last song
  if (currentSong) {
    songs.push(currentSong);
  }

  return songs;
}

/**
 * Merge overlapping time segments into non-overlapping ones
 */
function mergeOverlappingSegments(
  songs: DetectedSong[]
): Array<{ startTime: number; endTime: number }> {
  if (songs.length === 0) return [];

  // Sort by start time
  const sorted = [...songs].sort((a, b) => a.startTime - b.startTime);

  const merged: Array<{ startTime: number; endTime: number }> = [];
  let current = { startTime: sorted[0].startTime, endTime: sorted[0].endTime };

  for (let i = 1; i < sorted.length; i++) {
    const song = sorted[i];

    // If overlaps with current, extend it
    if (song.startTime <= current.endTime) {
      current.endTime = Math.max(current.endTime, song.endTime);
    } else {
      // No overlap, save current and start new
      merged.push(current);
      current = { startTime: song.startTime, endTime: song.endTime };
    }
  }

  // Don't forget the last one
  merged.push(current);

  return merged;
}

/**
 * Calculate gaps (non-music segments) from detected songs
 */
export function calculateGaps(
  songs: DetectedSong[],
  totalDuration: number,
  options: {
    minGapDuration?: number;  // minimum gap to include (default: 30)
    padding?: number;         // padding around songs in seconds (default: 5)
  } = {}
): SongGap[] {
  const minGapDuration = options.minGapDuration ?? 30;
  const padding = options.padding ?? 5;

  if (songs.length === 0) {
    return [{ startTime: 0, endTime: totalDuration, duration: totalDuration }];
  }

  // First merge all overlapping songs into continuous music segments
  const musicSegments = mergeOverlappingSegments(songs);

  const gaps: SongGap[] = [];
  let currentTime = 0;

  for (const segment of musicSegments) {
    const segStart = Math.max(0, segment.startTime - padding);
    const segEnd = Math.min(totalDuration, segment.endTime + padding);

    // Gap before this music segment
    if (segStart > currentTime + minGapDuration) {
      gaps.push({
        startTime: currentTime,
        endTime: segStart,
        duration: segStart - currentTime,
      });
    }

    currentTime = Math.max(currentTime, segEnd);
  }

  // Gap after last music segment
  if (totalDuration > currentTime + minGapDuration) {
    gaps.push({
      startTime: currentTime,
      endTime: totalDuration,
      duration: totalDuration - currentTime,
    });
  }

  return gaps;
}

/**
 * Get total music duration (after merging overlaps)
 */
export function getTotalMusicDuration(songs: DetectedSong[]): number {
  const merged = mergeOverlappingSegments(songs);
  return merged.reduce((acc, seg) => acc + (seg.endTime - seg.startTime), 0);
}

/**
 * Get audio duration using ffprobe
 */
async function getAudioDuration(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath,
    ]);

    let stdout = '';
    proc.stdout.on('data', (data: Buffer) => {
      stdout += data.toString();
    });

    proc.on('close', (code) => {
      if (code === 0) {
        resolve(parseFloat(stdout.trim()));
      } else {
        reject(new Error(`ffprobe failed with code ${code}`));
      }
    });

    proc.on('error', reject);
  });
}

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

// Re-export getAudioDuration for external use
export { getAudioDuration };
