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

const SONG_LOG_DIR = 'data/song-log';
const SEGMENTS_DIR = 'data/segments';

export interface LyricsDetectorOptions {
  provider?: ProviderName;
  chunkSeconds?: number;
  minLyricsRatio?: number;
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

Responde SOLO con JSON: {"isLyrics": true/false, "confidence": "high/medium/low", "songTitle": "si lo detectas", "artist": "si lo detectas"}`;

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
  const provider = createProvider(options.provider || 'ollama', {
    apiKey: process.env.DEEPSEEK_API_KEY || process.env.LLM_API_KEY,
  });

  // Group words into chunks
  const chunks: { text: string; start: number; end: number }[] = [];
  let currentChunk = { text: '', start: 0, end: 0 };
  let lastEnd = 0;

  for (const word of wordTimings) {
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

  for (const chunk of chunks) {
    const result = await detectLyrics(chunk.text, provider);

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
 */
export function extractSongs(segments: LyricsSegment[]): DetectedSong[] {
  const songs: DetectedSong[] = [];
  let currentSong: DetectedSong | null = null;

  for (const segment of segments) {
    if (segment.type === 'lyrics') {
      if (!currentSong) {
        currentSong = {
          start: formatTime(segment.start),
          end: formatTime(segment.end),
          confidence: segment.confidence > 0.8 ? 'high' : segment.confidence > 0.6 ? 'medium' : 'low',
        };

        // Extract title from reasoning if present
        const titleMatch = segment.reasoning.match(/Song: (.+)/);
        if (titleMatch) {
          currentSong.title = titleMatch[1];
        }
      } else {
        currentSong.end = formatTime(segment.end);
      }
    } else if (currentSong) {
      songs.push(currentSong);
      currentSong = null;
    }
  }

  if (currentSong) {
    songs.push(currentSong);
  }

  return songs;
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
