// Lyrics detection and classification

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import {
  formatTime,
  extractJSON,
  type WordTiming,
  type LyricsDetectionResult,
  type DetectedSong,
  type LyricsStats,
  type LyricsSegment,
} from '@toolkit/shared';
import { createProvider, withCache, type LLMProvider, type ProviderName } from '@toolkit/llm';
import { createSearchProvider } from '@toolkit/api';
import { isLowVolume } from './audio-utils';

const SONG_LOG_DIR = 'data/song-log';
const SEGMENTS_DIR = 'data/segments';

export interface LyricsDetectorOptions {
  provider?: ProviderName;
  chunkSeconds?: number;
  skipSeconds?: number;
  minLyricsRatio?: number;
  verbose?: boolean;
}

export interface SongLog {
  videoId: string;
  songs: DetectedSong[];
  stats: LyricsStats;
}

/**
 * Detect if text chunk is song lyrics
 */
export async function detectLyrics(
  text: string,
  provider: LLMProvider
): Promise<LyricsDetectionResult> {
  const cacheKey = `lyrics:${text.slice(0, 200)}`;

  const { value } = await withCache(
    cacheKey,
    async () => {
      const systemPrompt = `Detecta si el texto son letras de canción o habla normal.

Indicadores de LETRAS:
- Frases repetitivas o con rima
- Estructura poética, metáforas
- Primera persona emocional
- Sin contexto conversacional

Indicadores de HABLA:
- Conversación natural
- Explicaciones, comentarios
- Interacción con chat
- Contexto de streaming

Responde SOLO con JSON: {"isLyrics": true/false, "confidence": "high/medium/low"}`;

      const prompt = `Texto: "${text.slice(0, 500)}"`;
      const response = await provider.complete(prompt, systemPrompt);

      const result = extractJSON<LyricsDetectionResult>(response);
      return result || { isLyrics: false, confidence: 'low' as const };
    },
    { namespace: 'lyrics-detection' }
  );

  return value;
}

/**
 * Classify transcript into SPEECH/LYRICS/MIXED segments
 */
export async function classifyTranscript(
  wordTimings: WordTiming[],
  options: LyricsDetectorOptions = {}
): Promise<LyricsSegment[]> {
  const chunkSeconds = options.chunkSeconds || 30;
  const skipSeconds = options.skipSeconds || 0;
  const provider = createProvider(options.provider || 'ollama', {
    apiKey: process.env.DEEPSEEK_API_KEY || process.env.LLM_API_KEY,
  });

  // Filter words after skip time
  const filteredWords = skipSeconds > 0
    ? wordTimings.filter(w => w.startTime >= skipSeconds)
    : wordTimings;

  // Group words into chunks
  const chunks: { text: string; start: number; end: number }[] = [];
  let currentChunk = { text: '', start: 0, end: 0 };
  let lastEnd = 0;

  for (const word of filteredWords) {
    // Gap detection (>3s gap might indicate segment break)
    const gap = word.startTime - lastEnd;

    if (currentChunk.text && (word.startTime >= currentChunk.start + chunkSeconds || gap > 3)) {
      currentChunk.text = currentChunk.text.trim();
      if (currentChunk.text) {
        chunks.push({ ...currentChunk });
      }
      currentChunk = { text: '', start: word.startTime, end: 0 };
    }

    if (!currentChunk.text) {
      currentChunk.start = word.startTime;
    }
    currentChunk.text += ` ${word.word}`;
    currentChunk.end = word.endTime;
    lastEnd = word.endTime;
  }

  // Add final chunk
  if (currentChunk.text.trim()) {
    chunks.push(currentChunk);
  }

  // Classify each chunk
  const segments: LyricsSegment[] = [];
  const totalChunks = chunks.length;
  const startTime = Date.now();

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const chunkStart = Date.now();

    const result = await detectLyrics(chunk.text, provider);

    const chunkTime = Date.now() - chunkStart;

    let type: 'lyrics' | 'speech' | 'mixed' = 'speech';
    if (result.isLyrics) {
      type = result.confidence === 'high' ? 'lyrics' : 'mixed';
    }

    segments.push({
      start: chunk.start,
      end: chunk.end,
      type,
      confidence: result.confidence === 'high' ? 0.9 : result.confidence === 'medium' ? 0.7 : 0.5,
      reasoning: result.songTitle ? `Song: ${result.songTitle}` : type,
    });

    if (options.verbose) {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      const cached = chunkTime < 50 ? ' (cached)' : '';
      const typeIcon = type === 'lyrics' ? '🎵' : type === 'mixed' ? '🎤' : '💬';
      console.log(`  [${i + 1}/${totalChunks}] ${formatTime(chunk.start)} ${typeIcon} ${type}${cached} (${elapsed}s)`);
    }
  }

  return segments;
}

/**
 * Calculate lyrics statistics
 */
export function calculateLyricsStats(segments: LyricsSegment[]): LyricsStats {
  const totalChunks = segments.length;
  const lyricsChunks = segments.filter(s => s.type === 'lyrics').length;
  const speechChunks = segments.filter(s => s.type === 'speech').length;
  const lyricsRatio = totalChunks > 0 ? lyricsChunks / totalChunks : 0;

  return {
    totalChunks,
    lyricsChunks,
    speechChunks,
    lyricsRatio,
  };
}

/**
 * Extract detected songs from segments
 * Groups consecutive non-speech segments (lyrics + mixed) as one song
 * Only speech segments are considered boundaries
 * Merges songs that are close together (< 2 min gap)
 */
export function extractSongs(segments: LyricsSegment[], maxGapSeconds = 90): DetectedSong[] {
  const songs: DetectedSong[] = [];
  let currentSong: DetectedSong | null = null;
  let lyricsCount = 0;

  function timeToSeconds(time: string): number {
    const parts = time.split(':').map(Number);
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }

  for (const segment of segments) {
    // lyrics or mixed = part of a song
    if (segment.type === 'lyrics' || segment.type === 'mixed') {
      if (!currentSong) {
        currentSong = {
          start: formatTime(segment.start),
          end: formatTime(segment.end),
          confidence: 'low',
        };
        lyricsCount = segment.type === 'lyrics' ? 1 : 0;
      } else {
        currentSong.end = formatTime(segment.end);
        if (segment.type === 'lyrics') lyricsCount++;
      }
    } else {
      // speech = boundary, close current song if exists
      if (currentSong && lyricsCount > 0) {
        // Only save if we had at least one lyrics segment (not just mixed)
        currentSong.confidence = lyricsCount >= 3 ? 'high' : lyricsCount >= 2 ? 'medium' : 'low';
        songs.push(currentSong);
      }
      currentSong = null;
      lyricsCount = 0;
    }
  }

  if (currentSong && lyricsCount > 0) {
    currentSong.confidence = lyricsCount >= 3 ? 'high' : lyricsCount >= 2 ? 'medium' : 'low';
    songs.push(currentSong);
  }

  // Merge songs that are close together (likely same song with brief interruption)
  const merged: DetectedSong[] = [];
  for (const song of songs) {
    const last = merged[merged.length - 1];
    if (last) {
      const lastEnd = timeToSeconds(last.end);
      const songStart = timeToSeconds(song.start);
      const gap = songStart - lastEnd;

      if (gap < maxGapSeconds) {
        // Merge: extend last song to include this one
        last.end = song.end;
        // Keep higher confidence
        if (song.confidence === 'high' || last.confidence === 'high') {
          last.confidence = 'high';
        } else if (song.confidence === 'medium' || last.confidence === 'medium') {
          last.confidence = 'medium';
        }
        continue;
      }
    }
    merged.push({ ...song });
  }

  return merged;
}

/**
 * Save song log
 */
export function saveSongLog(videoId: string, songs: DetectedSong[], stats: LyricsStats): void {
  if (!existsSync(SONG_LOG_DIR)) {
    mkdirSync(SONG_LOG_DIR, { recursive: true });
  }

  const log: SongLog = { videoId, songs, stats };
  writeFileSync(`${SONG_LOG_DIR}/${videoId}.json`, JSON.stringify(log, null, 2));
}

/**
 * Read song log
 */
export function readSongLog(videoId: string): SongLog | null {
  const path = `${SONG_LOG_DIR}/${videoId}.json`;

  if (!existsSync(path)) {
    return null;
  }

  try {
    return JSON.parse(readFileSync(path, 'utf-8')) as SongLog;
  } catch {
    return null;
  }
}

/**
 * Save segments
 */
export function saveSegments(videoId: string, segments: LyricsSegment[]): void {
  if (!existsSync(SEGMENTS_DIR)) {
    mkdirSync(SEGMENTS_DIR, { recursive: true });
  }

  writeFileSync(`${SEGMENTS_DIR}/${videoId}.json`, JSON.stringify(segments, null, 2));
}

export interface IdentifyOptions {
  verbose?: boolean;
  provider?: ProviderName;
  dryRun?: boolean;
  limit?: number;
  audioPath?: string;
  volumeThreshold?: number;  // dB, default -28
  outputDir?: string;  // Directory to save dry-run files
}

/**
 * Identify song titles using Genius API
 * Only uses text from 'lyrics' segments (not 'mixed') for cleaner search
 */
export async function identifySongTitles(
  songs: DetectedSong[],
  wordTimings: WordTiming[],
  segments: LyricsSegment[],
  options: IdentifyOptions = {}
): Promise<DetectedSong[]> {
  const genius = createSearchProvider('genius');

  function timeToSeconds(time: string): number {
    const parts = time.split(':').map(Number);
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }

  // Get only the time ranges that are pure 'lyrics' (not 'mixed')
  const lyricsRanges = segments
    .filter(s => s.type === 'lyrics')
    .map(s => ({ start: s.start, end: s.end }));

  function isInLyricsRange(time: number): boolean {
    return lyricsRanges.some(r => time >= r.start && time <= r.end);
  }

  const identified: DetectedSong[] = [];
  const songsToProcess = options.limit ? songs.slice(0, options.limit) : songs;

  for (let i = 0; i < songsToProcess.length; i++) {
    const song = songsToProcess[i];

    // Get text ONLY from 'lyrics' segments within this song block
    const startSec = timeToSeconds(song.start);
    const endSec = timeToSeconds(song.end);
    const words = wordTimings.filter(w =>
      w.startTime >= startSec &&
      w.endTime <= endSec &&
      isInLyricsRange(w.startTime)
    );
    const fullLyrics = words.map(w => w.word).join(' ');

    // Send full lyrics text (up to 500 chars) for better matching
    const lyricsText = fullLyrics.slice(0, 500).trim();

    const duration = endSec - startSec;

    // Volume check: skip low volume segments (likely background music)
    // Applied before dry-run so we only see songs that would actually be sent to Genius
    if (options.audioPath) {
      const threshold = options.volumeThreshold ?? -28;
      const { isLow, volume } = await isLowVolume(options.audioPath, startSec, duration, threshold);
      if (isLow) {
        identified.push(song);
        if (options.verbose || options.dryRun) {
          console.log(`  [${i + 1}/${songsToProcess.length}] ${song.start} - ${song.end} (${Math.round(duration)}s)`);
          console.log(`    ✗ Low volume (${volume.toFixed(1)} dB < ${threshold} dB) - skipping`);
        }
        continue;
      }
    }

    // Dry run mode: save to file and skip Genius
    if (options.dryRun) {
      const outDir = options.outputDir || 'data/dry-run';
      if (!existsSync(outDir)) {
        mkdirSync(outDir, { recursive: true });
      }
      const filename = `${outDir}/song_${String(i + 1).padStart(2, '0')}_${song.start.replace(/:/g, '-')}.txt`;
      const content = `Time: ${song.start} - ${song.end} (${Math.round(duration)}s, ${words.length} words)\n\n${fullLyrics}`;
      writeFileSync(filename, content);
      console.log(`  [${i + 1}/${songsToProcess.length}] ${song.start} - ${song.end} → ${filename}`);
      identified.push(song);
      continue;
    }

    if (options.verbose) {
      console.log(`  [${i + 1}/${songsToProcess.length}] ${song.start} (${Math.round(duration)}s, ${words.length} words)`);
      console.log(`    Query: "${lyricsText.slice(0, 60)}..."`);
    }

    if (lyricsText.length < 20) {
      identified.push(song);
      if (options.verbose) {
        console.log(`    ✗ Too short to search`);
      }
      continue;
    }

    try {
      const results = await genius.search(lyricsText, { limit: 3 });

      if (results.length === 0) {
        identified.push(song);
        if (options.verbose) {
          console.log(`    ✗ No results`);
        }
        continue;
      }

      // Take the first result (highest relevance)
      const match = results[0];
      const titleWithArtist = `${match.title} - ${match.artist}`;

      identified.push({
        ...song,
        title: titleWithArtist,
      });

      if (options.verbose) {
        console.log(`    ✓ ${titleWithArtist}`);
      }
    } catch (error) {
      identified.push(song);
      if (options.verbose) {
        console.log(`    Error: ${error}`);
      }
    }
  }

  return identified;
}
