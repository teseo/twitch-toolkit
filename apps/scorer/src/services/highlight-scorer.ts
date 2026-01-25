// Highlight detection and scoring with LLM

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import {
  formatTime,
  extractJSON,
  type WordTiming,
  type TranscriptChunk,
  type HighlightScore,
  type SourceMetadata,
  type LyricsStats,
  type LyricsSegment,
} from '@toolkit/shared';
import { createProvider, type LLMProvider, type ProviderName } from '@toolkit/llm';
import { classifyTranscript, calculateLyricsStats, saveSongLog, extractSongs, saveSegments } from './lyrics-detector';

const HIGHLIGHTS_DIR = 'data/highlights';

// Explicit signal phrases that indicate noteworthy moments
const EXPLICIT_SIGNALS = [
  'momento épico',
  'esto es para recordar',
  'hay que recordar',
  'esto es memorable',
  'esto es histórico',
  'señoras y señores',
  'llm',
  'inteligencia artificial',
];

export interface ScorerOptions {
  chunkMinutes?: number;
  minScore?: number;
  skipMinutes?: number;
  force?: boolean;
  provider?: ProviderName;
  detectLyrics?: boolean;
  outputDir?: string;
}

export interface ScorerResult {
  videoId: string;
  totalChunks: number;
  durationSeconds: number;
  highlights: HighlightScore[];
  outputPath: string;
  stats?: LyricsStats;
  source?: SourceMetadata;
}

/**
 * Group words into time-based chunks
 */
export function groupWordsIntoChunks(
  wordTimings: WordTiming[],
  chunkMinutes: number
): TranscriptChunk[] {
  const chunkSeconds = chunkMinutes * 60;
  const chunks: TranscriptChunk[] = [];
  let currentChunk: TranscriptChunk | null = null;
  let currentWords: string[] = [];

  for (const word of wordTimings) {
    const chunkIndex = Math.floor(word.startTime / chunkSeconds);
    const chunkStart = chunkIndex * chunkSeconds;
    const chunkEnd = chunkStart + chunkSeconds;

    if (!currentChunk || word.startTime >= currentChunk.endTime) {
      if (currentChunk && currentWords.length > 0) {
        currentChunk.text = currentWords.join(' ');
        currentChunk.wordCount = currentWords.length;
        chunks.push(currentChunk);
      }

      currentChunk = {
        text: '',
        startTime: chunkStart,
        endTime: chunkEnd,
        wordCount: 0,
      };
      currentWords = [];
    }

    currentWords.push(word.word);
  }

  // Add final chunk
  if (currentChunk && currentWords.length > 0) {
    currentChunk.text = currentWords.join(' ');
    currentChunk.wordCount = currentWords.length;
    chunks.push(currentChunk);
  }

  return chunks;
}

/**
 * Pre-scan for explicit signals in text
 */
export function preScanExplicitSignals(wordTimings: WordTiming[], chunkMinutes: number = 2): Map<number, string[]> {
  const chunkSeconds = chunkMinutes * 60;
  const fullText = wordTimings.map(w => w.word.toLowerCase()).join(' ');
  const signals = new Map<number, string[]>();

  for (const signal of EXPLICIT_SIGNALS) {
    let pos = 0;
    while ((pos = fullText.indexOf(signal, pos)) !== -1) {
      // Find corresponding word timing
      let charCount = 0;
      for (let i = 0; i < wordTimings.length; i++) {
        charCount += wordTimings[i].word.length + 1;
        if (charCount > pos) {
          const chunkIndex = Math.floor(wordTimings[i].startTime / chunkSeconds);
          if (!signals.has(chunkIndex)) {
            signals.set(chunkIndex, []);
          }
          signals.get(chunkIndex)!.push(signal);
          break;
        }
      }
      pos += signal.length;
    }
  }

  return signals;
}

/**
 * Score a single chunk with LLM
 */
async function scoreChunkWithLLM(
  chunk: TranscriptChunk,
  index: number,
  provider: LLMProvider
): Promise<{ score: number; reason: string } | null> {
  const systemPrompt = `Eres un detector de highlights de streaming. Analiza fragmentos de transcripción y puntúa del 1-10 su potencial como clip viral.

Criterios:
- 9-10: Momentos épicos, reacciones intensas, frases memorables
- 7-8: Contenido entretenido, situaciones divertidas
- 4-6: Interesante pero no clipeable
- 1-3: Charla mundana, silencios, contenido repetitivo

Responde SOLO con JSON: {"score": N, "reason": "explicación breve"}`;

  const prompt = `Fragmento [${formatTime(chunk.startTime)} - ${formatTime(chunk.endTime)}]:
"${chunk.text.slice(0, 500)}"

Puntúa este fragmento:`;

  try {
    const response = await provider.complete(prompt, systemPrompt);
    const result = extractJSON<{ score: number; reason: string }>(response);

    if (result && typeof result.score === 'number') {
      return {
        score: Math.min(10, Math.max(1, result.score)),
        reason: result.reason || '',
      };
    }
  } catch (error) {
    console.error(`Error scoring chunk ${index}:`, error);
  }

  return null;
}

/**
 * Score highlights from transcript
 */
export async function scoreHighlights(
  videoId: string,
  wordTimings: WordTiming[],
  options: ScorerOptions = {}
): Promise<ScorerResult> {
  const chunkMinutes = options.chunkMinutes || 2;
  const minScore = options.minScore || 7;
  const skipMinutes = options.skipMinutes || 0;
  const outputDir = options.outputDir || HIGHLIGHTS_DIR;
  const outputPath = `${outputDir}/${videoId}.json`;

  // Check existing
  if (!options.force && existsSync(outputPath)) {
    const existing = JSON.parse(readFileSync(outputPath, 'utf-8')) as ScorerResult;
    return existing;
  }

  // Create provider
  const provider = createProvider(options.provider || 'ollama', {
    apiKey: process.env.DEEPSEEK_API_KEY || process.env.LLM_API_KEY,
  });

  // Filter words after skip time
  const skipSeconds = skipMinutes * 60;
  const filteredWords = wordTimings.filter(w => w.startTime >= skipSeconds);

  // Group into chunks
  const chunks = groupWordsIntoChunks(filteredWords, chunkMinutes);
  console.log(`Processing ${chunks.length} chunks...`);

  // Pre-scan for explicit signals
  const explicitSignals = preScanExplicitSignals(filteredWords, chunkMinutes);

  // Detect lyrics if enabled
  let lyricsSegments: LyricsSegment[] = [];
  let lyricsStats: LyricsStats | undefined;

  if (options.detectLyrics) {
    console.log('Detecting lyrics segments...');
    lyricsSegments = await classifyTranscript(filteredWords, {
      provider: options.provider,
      chunkSeconds: 30,
    });
    lyricsStats = calculateLyricsStats(lyricsSegments);
    console.log(`Lyrics detection: ${lyricsStats.lyricsChunks} lyrics / ${lyricsStats.speechChunks} speech chunks (${(lyricsStats.lyricsRatio * 100).toFixed(1)}% lyrics)`);

    // Save segments and song log
    saveSegments(videoId, lyricsSegments);
    const songs = extractSongs(lyricsSegments);
    saveSongLog(videoId, songs, lyricsStats);
  }

  // Helper to check if a time range overlaps with lyrics
  const isLyricsChunk = (startTime: number, endTime: number): boolean => {
    if (!options.detectLyrics || lyricsSegments.length === 0) return false;
    return lyricsSegments.some(
      seg => seg.type === 'lyrics' && seg.start < endTime && seg.end > startTime
    );
  };

  // Score each chunk
  const highlights: HighlightScore[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const signals = explicitSignals.get(i);

    // Skip lyrics chunks when detect-lyrics is enabled
    if (isLyricsChunk(chunk.startTime, chunk.endTime)) {
      continue;
    }

    // If chunk has explicit signals, give it max score
    if (signals && signals.length > 0) {
      highlights.push({
        chunkIndex: i,
        startTime: chunk.startTime,
        endTime: chunk.endTime,
        startTimeFormatted: formatTime(chunk.startTime),
        endTimeFormatted: formatTime(chunk.endTime),
        score: 10,
        reason: `Explicit signal: ${signals.join(', ')}`,
        text: chunk.text.slice(0, 200),
        tag: 'explicit-signal',
      });
      continue;
    }

    // Score with LLM
    const result = await scoreChunkWithLLM(chunk, i, provider);

    if (result && result.score >= minScore) {
      highlights.push({
        chunkIndex: i,
        startTime: chunk.startTime,
        endTime: chunk.endTime,
        startTimeFormatted: formatTime(chunk.startTime),
        endTimeFormatted: formatTime(chunk.endTime),
        score: result.score,
        reason: result.reason,
        text: chunk.text.slice(0, 200),
      });
    }

    // Progress
    if ((i + 1) % 10 === 0) {
      console.log(`Processed ${i + 1}/${chunks.length} chunks, found ${highlights.length} highlights`);
    }
  }

  // Sort by score descending
  highlights.sort((a, b) => b.score - a.score);

  // Calculate duration
  const durationSeconds = wordTimings.length > 0
    ? wordTimings[wordTimings.length - 1].endTime
    : 0;

  // Save result
  const result: ScorerResult = {
    videoId,
    totalChunks: chunks.length,
    durationSeconds,
    highlights,
    outputPath,
    stats: lyricsStats,
  };

  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }
  writeFileSync(outputPath, JSON.stringify(result, null, 2));

  console.log(`Found ${highlights.length} highlights, saved to ${outputPath}`);
  return result;
}

/**
 * Read existing highlights
 */
export function readHighlights(videoId: string, outputDir = HIGHLIGHTS_DIR): ScorerResult | null {
  const path = `${outputDir}/${videoId}.json`;

  if (!existsSync(path)) {
    return null;
  }

  try {
    return JSON.parse(readFileSync(path, 'utf-8')) as ScorerResult;
  } catch {
    return null;
  }
}
