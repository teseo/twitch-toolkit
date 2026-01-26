#!/usr/bin/env bun
// CLI: Detect songs in audio using Demucs + Parakeet + Genius

import { loadRootEnv } from '@toolkit/shared';
loadRootEnv();

import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'fs';
import { parseArgs } from 'util';
import { basename, dirname, join } from 'path';
import { spawn } from 'child_process';
import { separateVocals, findAudioSegments } from '../services/demucs';
import { transcribeAudio } from '../services/transcriber';
import { transcribeWithWhisper } from '../services/whisper-transcriber';
import { createSearchProvider } from '@toolkit/api';
import { createProvider, type LLMProvider } from '@toolkit/llm';
import { formatTime, extractJSON, type WordTiming } from '@toolkit/shared';

const DRY_RUN_DIR = 'data/dry-run';
const MAX_SEGMENT_DURATION = 40; // Max seconds to pass to Demucs (for speed)

/**
 * Extract a segment from audio file using ffmpeg
 */
async function extractSegment(
  inputPath: string,
  start: number,
  end: number,
  outputPath: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-ss', start.toString(),
      '-i', inputPath,
      '-t', (end - start).toString(),
      '-ar', '44100',  // Sample rate for Demucs
      '-ac', '2',       // Stereo
      outputPath,
    ];

    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'ignore'] });

    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`ffmpeg failed with code ${code}`));
      } else {
        resolve();
      }
    });

    proc.on('error', reject);
  });
}

interface SongIdentification {
  title: string | null;
  artist: string | null;
  confidence: 'high' | 'medium' | 'low';
  keywords: string;
}

/**
 * Try to identify song title from garbled lyrics using LLM
 * If can't identify, extract clean keywords for Genius search
 */
async function identifySong(lyrics: string, llm: LLMProvider): Promise<SongIdentification> {
  const systemPrompt = `Eres un experto en música española y latina. Recibes una transcripción automática de una canción (puede tener errores, mezclar español con italiano/portugués).

Tu tarea:
1. Si reconoces la canción, devuelve título y artista
2. Si no la reconoces, extrae palabras clave limpias en español

Responde SOLO con JSON:
{
  "title": "Título de la canción" o null,
  "artist": "Nombre del artista" o null,
  "confidence": "high" si estás seguro, "medium" si crees reconocerla, "low" si no,
  "keywords": "palabras clave en español separadas por espacios"
}`;

  const response = await llm.complete(
    `Letra transcrita: "${lyrics.slice(0, 500)}"`,
    systemPrompt
  );

  try {
    const parsed = extractJSON<SongIdentification>(response);
    if (parsed) return parsed;
  } catch {}

  // Fallback: just use the response as keywords
  return {
    title: null,
    artist: null,
    confidence: 'low',
    keywords: response.replace(/[^a-záéíóúñü\s]/gi, ' ').trim().slice(0, 100),
  };
}

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    audio: { type: 'string', short: 'a' },
    vocals: { type: 'string' },
    transcriber: { type: 'string', short: 't', default: 'whisper' },
    language: { type: 'string', default: 'es' },
    'volume-threshold': { type: 'string', default: '-28' },
    'chunk-seconds': { type: 'string', default: '30' },
    'min-duration': { type: 'string', default: '20' },
    'skip-minutes': { type: 'string', default: '10' },
    'dry-run': { type: 'boolean', default: false },
    'skip-llm': { type: 'boolean', default: false },
    'all-segments': { type: 'boolean', default: false },
    force: { type: 'boolean', short: 'f', default: false },
    verbose: { type: 'boolean', short: 'v', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(`
Usage: bun run detect-songs --audio <audio-file>
       bun run detect-songs --vocals <vocals-file>

Pipeline:
  1. Volume scan: find segments with music in raw audio (fast)
  2. Extract first segment with ffmpeg (fast)
  3. Demucs: separate vocals from segment only (1-2 min vs hours)
  4. Transcribe vocals with Whisper (default) or Parakeet
  5. LLM: identify song from lyrics
  6. Genius: verify song title
  7. Stop on first match (or continue with --all-segments)

Options:
  --audio, -a <path>       Audio file path (runs Demucs first)
  --vocals <path>          Pre-separated vocals file (skips Demucs)
  --transcriber, -t <name> Transcriber: whisper (default) or parakeet
  --language <code>        Language code for Whisper (default: es)
  --volume-threshold <dB>  Vocals volume threshold (default: -28)
  --chunk-seconds <n>      Scan chunk size in seconds (default: 10)
  --min-duration <n>       Minimum song duration in seconds (default: 20)
  --skip-minutes <n>       Skip first N minutes of audio (default: 10)
  --dry-run                Save lyrics to files without calling Genius
  --skip-llm               Pass lyrics directly to Genius (no LLM processing)
  --all-segments           Process all segments (default: stop after first match)
  --force, -f              Force re-processing (ignore cache)
  --verbose, -v            Show detailed progress
  --help, -h               Show this help
`);
  process.exit(0);
}

interface DetectedSong {
  start: string;
  end: string;
  duration: number;
  volume: number;
  lyrics: string;
  wordCount: number;
  title?: string;
  artist?: string;
}

async function main() {
  const audioPath = values.audio || positionals[0];
  const vocalsInput = values.vocals;

  if (!audioPath && !vocalsInput) {
    console.error('Error: Provide --audio or --vocals');
    process.exit(1);
  }

  const volumeThreshold = parseFloat(values['volume-threshold'] || '-28');
  const chunkSeconds = parseInt(values['chunk-seconds'] || '30', 10);
  const minDuration = parseInt(values['min-duration'] || '20', 10);
  const skipMinutes = parseInt(values['skip-minutes'] || '10', 10);
  const skipSeconds = skipMinutes * 60;
  const processAllSegments = values['all-segments'];

  const transcriber = values.transcriber || 'whisper';
  const language = values.language || 'es';
  const skipLlm = values['skip-llm'];

  // If vocals provided directly, use old flow (skip volume scan + demucs)
  if (vocalsInput) {
    if (!existsSync(vocalsInput)) {
      console.error(`Error: Vocals file not found: ${vocalsInput}`);
      process.exit(1);
    }

    console.log(`\n🎵 Detect Songs Pipeline (vocals mode)`);
    console.log(`   Vocals: ${vocalsInput}`);
    console.log(`   Volume threshold: ${volumeThreshold} dB`);
    console.log(`   Min duration: ${minDuration}s\n`);

    // Use existing vocals-based flow
    await processVocalsFile(vocalsInput, {
      volumeThreshold, chunkSeconds, minDuration, processAllSegments,
      transcriber, language, skipLlm,
      force: values.force, verbose: values.verbose, dryRun: values['dry-run'],
    });
    return;
  }

  // New optimized flow: volume scan on raw audio first
  if (!existsSync(audioPath!)) {
    console.error(`Error: File not found: ${audioPath}`);
    process.exit(1);
  }

  const audioName = basename(audioPath!).replace(/\.[^.]+$/, '');

  console.log(`\n🎵 Detect Songs Pipeline`);
  console.log(`   Audio: ${audioPath}`);
  console.log(`   Volume threshold: ${volumeThreshold} dB`);
  console.log(`   Min duration: ${minDuration}s`);
  console.log(`   Skip first: ${skipMinutes} min\n`);

  // Step 1: Volume scan on raw audio
  console.log(`[1/6] Scanning for music segments...`);
  const segments = await findAudioSegments(audioPath!, {
    chunkSeconds,
    volumeThreshold,
    minDuration,
    verbose: values.verbose,
  });

  // Filter out segments before skip threshold
  const filteredSegments = segments.filter(seg => seg.start >= skipSeconds);

  if (filteredSegments.length === 0) {
    console.log(`  No segments found above ${volumeThreshold} dB (after skipping first ${skipMinutes} min)`);
    process.exit(0);
  }

  console.log(`  Found ${filteredSegments.length} potential song(s) (skipped ${segments.length - filteredSegments.length} in first ${skipMinutes} min)`);
  for (const seg of filteredSegments) {
    console.log(`    ${formatTime(seg.start)} - ${formatTime(seg.end)} (${Math.round(seg.end - seg.start)}s, ${seg.volume.toFixed(1)} dB)`);
  }

  // Setup
  const songs: DetectedSong[] = [];

  if (values['dry-run']) {
    if (!existsSync(DRY_RUN_DIR)) {
      mkdirSync(DRY_RUN_DIR, { recursive: true });
    }
  }

  const genius = values['dry-run'] ? null : createSearchProvider('genius');
  const llm = (values['dry-run'] || skipLlm) ? null : createProvider('deepseek', {
    apiKey: process.env.DEEPSEEK_API_KEY || process.env.LLM_API_KEY,
  });

  // Temp directory for segment extraction
  const tempDir = `data/temp_segments_${Date.now()}`;
  if (!existsSync(tempDir)) {
    mkdirSync(tempDir, { recursive: true });
  }

  // Process segments one at a time
  for (let i = 0; i < filteredSegments.length; i++) {
    const seg = filteredSegments[i];
    const segmentNum = i + 1;

    // Step 2: Extract segment from raw audio (cap at MAX_SEGMENT_DURATION for Demucs speed)
    const segmentDuration = Math.min(seg.end - seg.start, MAX_SEGMENT_DURATION);
    const segmentEnd = seg.start + segmentDuration;
    console.log(`\n[2/6] Extracting segment ${segmentNum}/${filteredSegments.length} (${formatTime(seg.start)} - ${formatTime(segmentEnd)})...`);
    const segmentPath = join(tempDir, `segment_${segmentNum}.wav`);
    await extractSegment(audioPath!, seg.start, segmentEnd, segmentPath);
    console.log(`  ✓ Extracted ${Math.round(segmentDuration)}s segment`);

    // Step 3: Run Demucs on segment only
    console.log(`\n[3/6] Separating vocals with Demucs...`);
    const separated = await separateVocals(segmentPath, {
      outputDir: tempDir,
      force: true,
      verbose: values.verbose,
    });

    // Step 4: Transcribe vocals
    let lyrics: string;
    let wordCount: number;

    if (transcriber === 'whisper') {
      console.log(`\n[4/6] Transcribing vocals with Whisper (${language})...`);
      const result = await transcribeWithWhisper(separated.vocals, {
        language,
        verbose: values.verbose,
      });
      lyrics = result.text;
      wordCount = result.wordTimings.length;
    } else {
      console.log(`\n[4/6] Transcribing vocals with Parakeet...`);
      const transcript = await transcribeAudio(separated.vocals, `segment_${segmentNum}`, {
        force: values.force,
        verbose: values.verbose,
      });
      lyrics = transcript.wordTimings.map(w => w.word).join(' ');
      wordCount = transcript.wordTimings.length;
    }

    console.log(`  Transcribed ${wordCount} words`);

    const song: DetectedSong = {
      start: formatTime(seg.start),
      end: formatTime(segmentEnd),
      duration: Math.round(segmentDuration),
      volume: seg.volume,
      lyrics,
      wordCount,
    };

    // Dry run: save to file
    if (values['dry-run']) {
      const filename = `${DRY_RUN_DIR}/${audioName}_song_${String(segmentNum).padStart(2, '0')}_${song.start.replace(/:/g, '-')}.txt`;
      const content = [
        `Song ${segmentNum}/${filteredSegments.length}`,
        `Time: ${song.start} - ${song.end}`,
        `Duration: ${song.duration}s`,
        `Words: ${song.wordCount}`,
        `Volume: ${song.volume.toFixed(1)} dB`,
        '',
        '─'.repeat(60),
        '',
        lyrics,
      ].join('\n');

      writeFileSync(filename, content);
      console.log(`\n[5/6] ${song.start} → ${filename}`);
      songs.push(song);

      if (!processAllSegments) {
        console.log(`  (stopping after first segment, use --all-segments to process all)`);
        break;
      }
      continue;
    }

    // Step 5-6: Identify with LLM + Genius
    console.log(`\n[5/6] ${skipLlm ? 'Searching Genius...' : 'Identifying with LLM + Genius...'}`);

    if (genius && lyrics.length >= 20) {
      try {
        let searchQuery: string;

        if (skipLlm) {
          searchQuery = lyrics.slice(0, 100).trim();
          if (values.verbose) {
            console.log(`  Query: "${searchQuery.slice(0, 50)}..."`);
          }
        } else if (llm) {
          const identification = await identifySong(lyrics, llm);

          if (identification.title) {
            console.log(`  LLM: "${identification.title}" by ${identification.artist} (${identification.confidence})`);
          } else {
            console.log(`  LLM keywords: "${identification.keywords}"`);
          }

          if (identification.title && identification.confidence !== 'low') {
            searchQuery = identification.title;
          } else if (identification.keywords.length >= 10) {
            searchQuery = identification.keywords;
          } else {
            console.log(`  → No identification`);
            songs.push(song);
            if (!processAllSegments && i < filteredSegments.length - 1) {
              console.log(`  Trying next segment...`);
            }
            continue;
          }
        } else {
          console.log(`  → No LLM configured`);
          songs.push(song);
          continue;
        }

        const results = await genius.search(searchQuery, { limit: 3 });
        if (results.length > 0) {
          song.title = results[0].title;
          song.artist = results[0].artist;
          console.log(`\n[6/6] → ${song.title} - ${song.artist}`);
          songs.push(song);

          if (!processAllSegments) {
            if (filteredSegments.length > 1) {
              console.log(`  (stopping after first match, use --all-segments to process all)`);
            }
            break;
          }
          continue;
        } else {
          console.log(`  → No match`);
        }
      } catch (error) {
        console.log(`  → Error: ${error}`);
      }
    } else {
      console.log(`  → Too short (${lyrics.length} chars)`);
    }

    songs.push(song);

    if (!processAllSegments && i < filteredSegments.length - 1) {
      console.log(`  Trying next segment...`);
    }
  }

  // Clean up temp directory
  try {
    const { rmSync } = await import('fs');
    rmSync(tempDir, { recursive: true, force: true });
  } catch {}

  // Summary
  console.log(`\n${'═'.repeat(60)}`);
  console.log(`Results: ${songs.length} song(s) detected`);
  console.log(`${'═'.repeat(60)}`);

  for (const song of songs) {
    const title = song.title ? `${song.title} - ${song.artist}` : '(unidentified)';
    console.log(`  ${song.start} - ${song.end} (${song.duration}s) ${title}`);
  }

  if (values['dry-run']) {
    console.log(`\nDry-run files saved to: ${DRY_RUN_DIR}/`);
  }
}

/**
 * Process a pre-separated vocals file (legacy flow)
 */
async function processVocalsFile(
  vocalsPath: string,
  options: {
    volumeThreshold: number;
    chunkSeconds: number;
    minDuration: number;
    processAllSegments: boolean;
    transcriber: string;
    language: string;
    skipLlm: boolean;
    force: boolean;
    verbose: boolean;
    dryRun: boolean;
  }
) {
  const audioName = basename(vocalsPath).replace(/\.[^.]+$/, '').replace(/_vocals$/, '');

  console.log(`[1/5] Skipping Demucs (vocals provided)`);

  // Step 2: Find segments with vocals
  console.log(`\n[2/5] Scanning for vocal segments...`);
  const segments = await findAudioSegments(vocalsPath, {
    chunkSeconds: options.chunkSeconds,
    volumeThreshold: options.volumeThreshold,
    minDuration: options.minDuration,
    verbose: options.verbose,
  });

  if (segments.length === 0) {
    console.log(`  No vocal segments found above ${options.volumeThreshold} dB`);
    process.exit(0);
  }

  console.log(`  Found ${segments.length} potential song(s)`);
  for (const seg of segments) {
    console.log(`    ${formatTime(seg.start)} - ${formatTime(seg.end)} (${Math.round(seg.end - seg.start)}s, ${seg.volume.toFixed(1)} dB)`);
  }

  const songs: DetectedSong[] = [];

  if (options.dryRun) {
    if (!existsSync(DRY_RUN_DIR)) {
      mkdirSync(DRY_RUN_DIR, { recursive: true });
    }
  }

  const genius = options.dryRun ? null : createSearchProvider('genius');
  const llm = (options.dryRun || options.skipLlm) ? null : createProvider('deepseek', {
    apiKey: process.env.DEEPSEEK_API_KEY || process.env.LLM_API_KEY,
  });

  const tempDir = join(dirname(vocalsPath), 'temp_segments');
  if (!existsSync(tempDir)) {
    mkdirSync(tempDir, { recursive: true });
  }

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const segmentNum = i + 1;

    console.log(`\n[3/5] Extracting segment ${segmentNum}/${segments.length} (${formatTime(seg.start)} - ${formatTime(seg.end)})...`);

    const segmentPath = join(tempDir, `segment_${segmentNum}.wav`);
    await extractSegment(vocalsPath, seg.start, seg.end, segmentPath);
    console.log(`  ✓ Extracted ${Math.round(seg.end - seg.start)}s segment`);

    let lyrics: string;
    let wordCount: number;

    if (options.transcriber === 'whisper') {
      console.log(`\n[4/5] Transcribing segment with Whisper (${options.language})...`);
      const result = await transcribeWithWhisper(segmentPath, {
        language: options.language,
        verbose: options.verbose,
      });
      lyrics = result.text;
      wordCount = result.wordTimings.length;
    } else {
      console.log(`\n[4/5] Transcribing segment with Parakeet...`);
      const transcript = await transcribeAudio(segmentPath, `segment_${segmentNum}`, {
        force: options.force,
        verbose: options.verbose,
      });
      lyrics = transcript.wordTimings.map(w => w.word).join(' ');
      wordCount = transcript.wordTimings.length;
    }

    console.log(`  Transcribed ${wordCount} words`);

    try {
      unlinkSync(segmentPath);
    } catch {}

    const song: DetectedSong = {
      start: formatTime(seg.start),
      end: formatTime(seg.end),
      duration: Math.round(seg.end - seg.start),
      volume: seg.volume,
      lyrics,
      wordCount,
    };

    if (options.dryRun) {
      const filename = `${DRY_RUN_DIR}/${audioName}_song_${String(segmentNum).padStart(2, '0')}_${song.start.replace(/:/g, '-')}.txt`;
      const content = [
        `Song ${segmentNum}/${segments.length}`,
        `Time: ${song.start} - ${song.end}`,
        `Duration: ${song.duration}s`,
        `Words: ${song.wordCount}`,
        `Volume: ${song.volume.toFixed(1)} dB`,
        '',
        '─'.repeat(60),
        '',
        lyrics,
      ].join('\n');

      writeFileSync(filename, content);
      console.log(`\n[5/5] ${song.start} → ${filename}`);
      songs.push(song);

      if (!options.processAllSegments) {
        console.log(`  (stopping after first segment, use --all-segments to process all)`);
        break;
      }
      continue;
    }

    console.log(`\n[5/5] ${options.skipLlm ? 'Searching Genius...' : 'Identifying with LLM + Genius...'}`);

    if (genius && lyrics.length >= 20) {
      try {
        let searchQuery: string;

        if (options.skipLlm) {
          searchQuery = lyrics.slice(0, 100).trim();
          if (options.verbose) {
            console.log(`  Query: "${searchQuery.slice(0, 50)}..."`);
          }
        } else if (llm) {
          const identification = await identifySong(lyrics, llm);

          if (identification.title) {
            console.log(`  LLM: "${identification.title}" by ${identification.artist} (${identification.confidence})`);
          } else {
            console.log(`  LLM keywords: "${identification.keywords}"`);
          }

          if (identification.title && identification.confidence !== 'low') {
            searchQuery = identification.title;
          } else if (identification.keywords.length >= 10) {
            searchQuery = identification.keywords;
          } else {
            console.log(`  → No identification`);
            songs.push(song);
            continue;
          }
        } else {
          console.log(`  → No LLM configured`);
          songs.push(song);
          continue;
        }

        const results = await genius.search(searchQuery, { limit: 3 });
        if (results.length > 0) {
          song.title = results[0].title;
          song.artist = results[0].artist;
          console.log(`  → ${song.title} - ${song.artist}`);
          songs.push(song);

          if (!options.processAllSegments) {
            if (segments.length > 1) {
              console.log(`  (stopping after first match, use --all-segments to process all)`);
            }
            break;
          }
          continue;
        } else {
          console.log(`  → No match`);
        }
      } catch (error) {
        console.log(`  → Error: ${error}`);
      }
    } else {
      console.log(`  → Too short (${lyrics.length} chars)`);
    }

    songs.push(song);

    if (!options.processAllSegments && i < segments.length - 1) {
      console.log(`  Trying next segment...`);
    }
  }

  try {
    const { rmdirSync } = await import('fs');
    rmdirSync(tempDir);
  } catch {}

  console.log(`\n${'═'.repeat(60)}`);
  console.log(`Results: ${songs.length} song(s) detected`);
  console.log(`${'═'.repeat(60)}`);

  for (const song of songs) {
    const title = song.title ? `${song.title} - ${song.artist}` : '(unidentified)';
    console.log(`  ${song.start} - ${song.end} (${song.duration}s) ${title}`);
  }

  if (options.dryRun) {
    console.log(`\nDry-run files saved to: ${DRY_RUN_DIR}/`);
  }
}

main().catch(console.error);
