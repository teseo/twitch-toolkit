import { mkdir } from "fs/promises";
import { existsSync } from "fs";
import type { LLMProvider } from "@toolkit/llm";

const SONG_LOG_DIR = "data/song-log";

export interface LyricsDetectionResult {
  isLyrics: boolean;
  confidence: "high" | "medium" | "low";
  songTitle?: string;
  artist?: string;
}

export interface DetectedSong {
  start: string;
  end: string;
  title?: string;
  artist?: string;
  confidence: "high" | "medium" | "low";
}

export interface SongLog {
  videoId: string;
  songs: DetectedSong[];
  stats: LyricsStats;
}

export interface LyricsStats {
  totalChunks: number;
  lyricsChunks: number;
  speechChunks: number;
  lyricsRatio: number;
}

export interface LyricsGuardrailWarning {
  type: "low_lyrics_ratio" | "high_lyrics_ratio";
  message: string;
  ratio: number;
}

/**
 * Formatea segundos a HH:MM:SS
 */
function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

/**
 * Detecta si un texto es letra de canción usando el LLM
 */
export async function detectLyrics(
  text: string,
  provider: LLMProvider
): Promise<LyricsDetectionResult> {
  const prompt = `Analiza este texto transcrito de un stream de música en vivo. ¿Es letra de canción o es el streamer hablando?

Texto:
"${text}"

IMPORTANTE: Responde SOLO en formato JSON válido, sin explicaciones adicionales:
{
  "isLyrics": <true si es letra de canción, false si es habla>,
  "confidence": "<high|medium|low>",
  "songTitle": "<título de la canción si lo reconoces, null si no>",
  "artist": "<artista si lo reconoces, null si no>"
}`;

  const response = await provider.complete(prompt);
  const jsonMatch = response.match(/\{[\s\S]*\}/);

  if (!jsonMatch) {
    return {
      isLyrics: false,
      confidence: "low",
    };
  }

  try {
    const parsed = JSON.parse(jsonMatch[0]) as {
      isLyrics: boolean;
      confidence: string;
      songTitle?: string | null;
      artist?: string | null;
    };

    const confidence = ["high", "medium", "low"].includes(parsed.confidence)
      ? (parsed.confidence as "high" | "medium" | "low")
      : "low";

    return {
      isLyrics: Boolean(parsed.isLyrics),
      confidence,
      songTitle: parsed.songTitle ?? undefined,
      artist: parsed.artist ?? undefined,
    };
  } catch {
    return {
      isLyrics: false,
      confidence: "low",
    };
  }
}

/**
 * Calcula estadísticas y genera warnings de guardrail
 */
export function calculateLyricsStats(
  totalChunks: number,
  lyricsChunks: number,
  minLyricsRatio: number = 0.30
): { stats: LyricsStats; warnings: LyricsGuardrailWarning[] } {
  const speechChunks = totalChunks - lyricsChunks;
  const lyricsRatio = totalChunks > 0 ? lyricsChunks / totalChunks : 0;

  const stats: LyricsStats = {
    totalChunks,
    lyricsChunks,
    speechChunks,
    lyricsRatio: Math.round(lyricsRatio * 100) / 100,
  };

  const warnings: LyricsGuardrailWarning[] = [];

  if (lyricsRatio < minLyricsRatio) {
    warnings.push({
      type: "low_lyrics_ratio",
      message: `Solo ${Math.round(lyricsRatio * 100)}% detectado como música. ¿Es este un stream musical? Revisa la detección.`,
      ratio: lyricsRatio,
    });
  }

  if (lyricsRatio > 0.95) {
    warnings.push({
      type: "high_lyrics_ratio",
      message: `El ${Math.round(lyricsRatio * 100)}% es música. Apenas hay contenido para highlights.`,
      ratio: lyricsRatio,
    });
  }

  return { stats, warnings };
}

/**
 * Guarda el log de canciones detectadas
 */
export async function saveSongLog(
  videoId: string,
  songs: DetectedSong[],
  stats: LyricsStats
): Promise<string> {
  await mkdir(SONG_LOG_DIR, { recursive: true });

  const outputPath = `${SONG_LOG_DIR}/${videoId}.json`;

  const songLog: SongLog = {
    videoId,
    songs,
    stats,
  };

  await Bun.write(outputPath, JSON.stringify(songLog, null, 2));

  return outputPath;
}

/**
 * Lee el log de canciones si existe
 */
export async function readSongLog(videoId: string): Promise<SongLog | null> {
  const path = `${SONG_LOG_DIR}/${videoId}.json`;

  if (!existsSync(path)) {
    return null;
  }

  try {
    const content = await Bun.file(path).text();
    return JSON.parse(content) as SongLog;
  } catch {
    return null;
  }
}

/**
 * Crea una entrada de canción detectada
 */
export function createDetectedSong(
  startTime: number,
  endTime: number,
  result: LyricsDetectionResult
): DetectedSong {
  return {
    start: formatTime(startTime),
    end: formatTime(endTime),
    title: result.songTitle,
    artist: result.artist,
    confidence: result.confidence,
  };
}
