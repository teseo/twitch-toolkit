#!/usr/bin/env bun
// CLI: Upload chapters and SEO metadata to YouTube video

import { loadRootEnv } from '@toolkit/shared';
loadRootEnv();

import { existsSync, readFileSync } from 'fs';
import { parseArgs } from 'util';
import { getYouTubeAuthClient, getVideoDetails, updateVideo } from '@toolkit/api';
import type { DetectedSong } from '../services/acrcloud';

/**
 * Remove accents from string (YouTube tags don't allow accented characters)
 */
function removeAccents(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    video: { type: 'string', short: 'v' },
    songs: { type: 'string', short: 's' },
    'dry-run': { type: 'boolean', default: false },
    'chapters-only': { type: 'boolean', default: false },
    verbose: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(`
Usage: bun run upload-chapters --video <video-id> --songs <songs.json>

Uploads song chapters and SEO-optimized metadata to a YouTube video.

Options:
  --video, -v <id>      YouTube video ID
  --songs, -s <path>    Path to song detection JSON file
  --dry-run             Show changes without uploading
  --chapters-only       Only update chapters, keep current title/tags
  --verbose             Show detailed output
  --help, -h            Show this help

Example:
  bun run upload-chapters --video -LG8pV-t61I --songs data/song-detection/-LG8pV-t61I.json
  bun run upload-chapters --video -LG8pV-t61I --songs data/song-detection/-LG8pV-t61I.json --dry-run
`);
  process.exit(0);
}

function formatTimestamp(seconds: number): string {
  const totalSecs = Math.floor(seconds);
  const h = Math.floor(totalSecs / 3600);
  const m = Math.floor((totalSecs % 3600) / 60);
  const s = totalSecs % 60;

  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) {
    return `${h}h ${m}min`;
  }
  return `${m} min`;
}

interface UniqueSong {
  title: string;
  artist: string;
  startTime: number;
}

/**
 * Normalize text for comparison (lowercase, trim, normalize accents)
 */
function normalizeForComparison(text: string): string {
  return text.toLowerCase().trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Truncate text to max length without cutting words
 */
function truncateAtWord(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;

  // Find the last space or newline before the limit
  const truncated = text.slice(0, maxLength);
  const lastSpace = Math.max(truncated.lastIndexOf(' '), truncated.lastIndexOf('\n'));

  if (lastSpace > maxLength * 0.8) {
    // Only use word boundary if it's reasonably close to the limit
    return text.slice(0, lastSpace).trimEnd();
  }

  // If no good break point, just truncate (rare edge case)
  return truncated;
}

/**
 * Pick the best version of a name (prefer capitalized, longer version)
 */
function pickBestName(existing: string, candidate: string): string {
  // Prefer the one with more uppercase letters (likely more properly formatted)
  const existingUpper = (existing.match(/[A-Z]/g) || []).length;
  const candidateUpper = (candidate.match(/[A-Z]/g) || []).length;

  if (candidateUpper > existingUpper) return candidate;
  if (existingUpper > candidateUpper) return existing;

  // If equal, prefer longer
  return candidate.length > existing.length ? candidate : existing;
}

function getUniqueSongs(songs: DetectedSong[]): UniqueSong[] {
  // Keep all songs, but deduplicate overlapping detections (within 60s of each other)
  const sorted = [...songs].sort((a, b) => a.startTime - b.startTime);
  const result: UniqueSong[] = [];

  // Track best name for each normalized key
  const bestNames = new Map<string, { title: string; artist: string }>();
  for (const song of sorted) {
    const artist = song.artists[0] || 'Unknown';
    const normalizedKey = `${normalizeForComparison(song.title)}|${normalizeForComparison(artist)}`;
    const existing = bestNames.get(normalizedKey);
    if (existing) {
      existing.title = pickBestName(existing.title, song.title);
      existing.artist = pickBestName(existing.artist, artist);
    } else {
      bestNames.set(normalizedKey, { title: song.title, artist });
    }
  }

  for (const song of sorted) {
    const artist = song.artists[0] || 'Unknown';
    const normalizedKey = `${normalizeForComparison(song.title)}|${normalizeForComparison(artist)}`;
    const best = bestNames.get(normalizedKey)!;

    // Check if this is a duplicate detection (same song within 3 min)
    const isDuplicate = result.some(r =>
      normalizeForComparison(r.title) === normalizeForComparison(song.title) &&
      normalizeForComparison(r.artist) === normalizeForComparison(artist) &&
      Math.abs(r.startTime - song.startTime) < 180
    );

    if (!isDuplicate) {
      result.push({
        title: best.title,
        artist: best.artist,
        startTime: song.startTime,
      });
    }
  }

  return result;
}

function generateChapters(songs: UniqueSong[]): string {
  const lines: string[] = ['00:00 Start'];

  for (const song of songs) {
    const timestamp = formatTimestamp(song.startTime);
    lines.push(`${timestamp} ${song.title} - ${song.artist}`);
  }

  return lines.join('\n');
}

// Most searchable artists - prioritize these in title (customize for your channel)
const TOP_ARTISTS = [
  'mecano', 'heroes del silencio', 'izal', 'arde bogota', 'triana',
  'los chunguitos', 'amistades peligrosas', 'el canto del loco', 'jarabe de palo',
  'vetusta morla', 'love of lesbian', 'la oreja de van gogh', 'amaral'
];

// Most searchable songs (customize for your channel)
const TOP_SONGS = [
  'laika', 'bendecida', 'copacabana', 'africanos en madrid', 'hijo de la luna',
  'entre dos tierras', 'maquillaje', 'la flaca', 'el club de los soñadores'
];

function generateSEOTitle(songs: UniqueSong[], currentTitle: string, duration: number): string {
  const songCount = songs.length;

  // Get artists sorted by popularity (check against TOP_ARTISTS)
  const artistCounts = new Map<string, { count: number; bestName: string; priority: number }>();
  for (const song of songs) {
    const normalized = normalizeForComparison(song.artist);
    const priority = TOP_ARTISTS.findIndex(a => normalized.includes(a));
    const existing = artistCounts.get(normalized);
    if (existing) {
      existing.count++;
      existing.bestName = pickBestName(existing.bestName, song.artist);
    } else {
      artistCounts.set(normalized, {
        count: 1,
        bestName: song.artist,
        priority: priority >= 0 ? priority : 999
      });
    }
  }

  // Sort by priority (known popular artists first), then by count
  const sortedArtists = [...artistCounts.values()]
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return b.count - a.count;
    })
    .map(a => a.bestName);

  // Get top songs that are popular, sorted by name length (shorter first for title)
  const popularSongs = songs
    .filter(s => TOP_SONGS.some(ts => normalizeForComparison(s.title).includes(ts)))
    .sort((a, b) => a.title.length - b.title.length)
    .slice(0, 4)
    .map(s => s.title);

  // If we don't have popular songs, take shortest ones
  const topSongs = popularSongs.length >= 2
    ? popularSongs
    : songs.slice().sort((a, b) => a.title.length - b.title.length).slice(0, 3).map(s => s.title);

  // Build title: "Covers de X, Y y más | Song1, Song2, Song3 | N temas en directo"
  // Rules: no duplicate "covers", no "y X y más" pattern
  const topTwoArtists = sortedArtists.slice(0, 2);

  // Try with 2 artists and 3 songs, reduce if too long
  let songsForTitle = topSongs.slice(0, 3);
  let artistsForTitle = topTwoArtists;

  // Use comma between artists to avoid "y X y más"
  let title = `Covers de ${artistsForTitle.join(', ')} y más | ${songsForTitle.join(', ')} | ${songCount} temas en directo`;

  // If too long, try with fewer songs
  if (title.length > 100 && songsForTitle.length > 2) {
    songsForTitle = topSongs.slice(0, 2);
    title = `Covers de ${artistsForTitle.join(', ')} y más | ${songsForTitle.join(', ')} | ${songCount} temas en directo`;
  }

  // If still too long, try with 1 artist
  if (title.length > 100) {
    artistsForTitle = [topTwoArtists[0]];
    title = `Covers de ${artistsForTitle[0]} y más | ${songsForTitle.join(', ')} | ${songCount} temas en directo`;
  }

  return truncateAtWord(title, 100);
}

function getUniqueArtists(songs: UniqueSong[]): string[] {
  const artistMap = new Map<string, string>();

  for (const song of songs) {
    const normalized = normalizeForComparison(song.artist);
    if (artistMap.has(normalized)) {
      artistMap.set(normalized, pickBestName(artistMap.get(normalized)!, song.artist));
    } else {
      artistMap.set(normalized, song.artist);
    }
  }

  return [...artistMap.values()];
}

const SOCIAL_LINKS = {
  twitch: 'https://www.twitch.tv/teseo',
  youtubeClips: 'https://www.youtube.com/channel/UCsY_ygfr_3-qepqzrttgzWg',
  youtubeMain: 'https://www.youtube.com/user/nochesdesombrayluz',
  web: 'https://www.javiermellado.com',
  spotify: 'https://open.spotify.com/artist/55PfJZW1qXtRvG9o1jAe4N',
  soundcloud: 'https://soundcloud.com/javiermelladomusica',
  instagram: 'https://instagram.com/javiermelladomusica',
  tiktok: 'https://tiktok.com/@javiermelladomusica',
  discord: 'https://discord.gg/Qh8yZAnUVC',
};

const ARTIST_BIO = `Soy Javier Mellado, músico multinstrumentista malagueño afincado en Escocia. Compositor, arreglista y productor musical.`;

const INSTRUMENTS = {
  guitarras: 'Gibson Les Paul, Fender Stratocaster, Fender Telecaster, Epiphone Sheraton, guitarra flamenca Ramón Marín 1965, Alhambra clásica, Takamine 12 cuerdas',
  cuerda: 'banjo, buzuki griego, buzuki irlandés, laúd árabe (oud), baglama turca, mandolina, dulcimer de los Apalaches, dobro, lap steel, bajo Hofner',
  otros: 'teclados, cajón flamenco, darbuka árabe, handpan, batería electrónica, flauta travesera, melódica',
};

function generateSEODescription(songs: UniqueSong[], chapters: string, duration: number, videoId: string): string {
  const artists = getUniqueArtists(songs);
  const durationStr = formatDuration(duration);

  // FOOTER is IMMUTABLE - always at the end
  const footer: string[] = [];
  footer.push('═══════════════════════════════════════════════════════════════');
  footer.push('🔗 SÍGUEME EN REDES:');
  footer.push('═══════════════════════════════════════════════════════════════');
  footer.push('');
  footer.push(`📺 Twitch (directos en vivo): ${SOCIAL_LINKS.twitch}`);
  footer.push(`🎬 YouTube (clips y highlights): ${SOCIAL_LINKS.youtubeClips}`);
  footer.push(`🎵 Spotify (música original): ${SOCIAL_LINKS.spotify}`);
  footer.push(`☁️ SoundCloud: ${SOCIAL_LINKS.soundcloud}`);
  footer.push(`📸 Instagram: ${SOCIAL_LINKS.instagram}`);
  footer.push(`🎵 TikTok: ${SOCIAL_LINKS.tiktok}`);
  footer.push(`💬 Discord (comunidad): ${SOCIAL_LINKS.discord}`);
  footer.push(`🌐 Web oficial: ${SOCIAL_LINKS.web}`);
  const footerText = footer.join('\n');

  // HEADER: Start with personal intro (not chapters)
  const header: string[] = [];
  header.push(`🎸 DIRECTO DE COVERS - ${durationStr.toUpperCase()} DE MÚSICA EN VIVO`);
  header.push('');
  header.push(ARTIST_BIO);
  header.push('');
  header.push(`En este directo interpreto ${songs.length} covers de artistas como ${artists.slice(0, 8).join(', ')} y muchos más. Covers acústicos en guitarra española, guitarra flamenca, guitarra eléctrica. Rock español, pop español, indie español, flamenco, música celta, folk, música árabe y más géneros.`);
  header.push('');
  const headerText = header.join('\n');

  // Calculate remaining space for middle content
  const maxLength = 5000;
  const reservedForFooter = footerText.length + 2; // +2 for newlines
  const reservedForHeader = headerText.length;
  const availableForMiddle = maxLength - reservedForHeader - reservedForFooter - 10; // buffer

  // MIDDLE CONTENT - order: canciones, artistas, instrumentos, call to action, keywords SEO
  const middleSections: string[][] = [];

  // 1. Song list with clickable chapters (timestamps MUST start at line beginning for YouTube)
  const songListSection = [
    '═══════════════════════════════════════════════════════════════',
    '🎵 SONGS IN THIS STREAM (click to jump to each song):',
    '═══════════════════════════════════════════════════════════════',
    '',
    '0:00 Start',
    ...songs.map(song => {
      const secs = Math.floor(song.startTime);
      const h = Math.floor(secs / 3600);
      const m = Math.floor((secs % 3600) / 60);
      const s = secs % 60;
      const timestamp = h > 0
        ? `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
        : `${m}:${s.toString().padStart(2, '0')}`;
      return `${timestamp} ${song.title} - ${song.artist}`;
    }),
    '',
  ];
  middleSections.push(songListSection);

  // 2. Artist list
  middleSections.push([
    '═══════════════════════════════════════════════════════════════',
    '🎤 ARTISTAS QUE SUENAN EN ESTE DIRECTO:',
    '═══════════════════════════════════════════════════════════════',
    '',
    artists.join(' • '),
    '',
  ]);

  // 3. Instruments section
  middleSections.push([
    '═══════════════════════════════════════════════════════════════',
    '🎸 INSTRUMENTOS EN ESTE DIRECTO:',
    '═══════════════════════════════════════════════════════════════',
    '',
    `Guitarras: ${INSTRUMENTS.guitarras}`,
    `Cuerda tradicional: ${INSTRUMENTS.cuerda}`,
    `Otros: ${INSTRUMENTS.otros}`,
    '',
  ]);

  // 4. Call to action
  middleSections.push([
    '═══════════════════════════════════════════════════════════════',
    '',
    '🔔 SUSCRÍBETE para más directos de música en vivo',
    '👍 Dale LIKE si te ha gustado',
    '💬 COMENTA qué canción te gustaría escuchar en el próximo directo',
    '🔗 COMPARTE con amigos que les guste la música en español',
    '',
  ]);

  // 5. Keywords SEO
  middleSections.push([
    '═══════════════════════════════════════════════════════════════',
    '',
    'Este directo incluye covers de Mecano, covers de Héroes del Silencio, covers de IZAL, covers de Triana, covers de Arde Bogotá, covers de Amistades Peligrosas, covers de Los Chunguitos, y muchos artistas más del rock español, pop español e indie español.',
    '',
    'Música en directo con guitarra acústica, guitarra española, guitarra flamenca y guitarra eléctrica. Géneros: rock español, pop español, indie español, flamenco fusión, música celta, folk, world music, música árabe.',
    '',
  ]);

  // 6. Hashtags
  const hashtags = [
    '#covers', '#coversacusticos', '#coversenespañol', '#guitarraacustica',
    '#guitarraespañola', '#musicaenvivo', '#directo', '#livemusic',
    '#rockespañol', '#popespañol', '#indieespañol', '#flamenco',
    '#cantautor', '#acousticcover', '#spanishguitar', '#multinstrumentista',
  ];
  middleSections.push([
    hashtags.join(' '),
    '',
  ]);

  // 7. Extra keywords for remaining space
  middleSections.push([
    'cover Laika Mecano, cover Bendecida Héroes del Silencio, cover Copacabana IZAL, cover Africanos en Madrid, covers guitarra española, covers guitarra acústica, música en vivo España, directo música, streaming música español.',
    '',
  ]);

  // Build middle by adding sections until we run out of space
  let middleText = '';
  for (const section of middleSections) {
    const sectionText = section.join('\n');
    if (middleText.length + sectionText.length <= availableForMiddle) {
      middleText += sectionText;
    }
    // If it doesn't fit, skip it (lower priority sections get dropped)
  }

  return headerText + middleText + '\n' + footerText;
}

function generateSEOTags(songs: UniqueSong[]): string[] {
  const tags = new Set<string>();

  // Base tags
  const baseTags = [
    'covers',
    'covers en español',
    'covers acústicos',
    'música en vivo',
    'directo',
    'live music',
    'acoustic covers',
    'guitarra',
    'guitar',
    'cantautor',
    'singer songwriter',
  ];
  baseTags.forEach(t => tags.add(t));

  // Artist tags (normalized)
  const artists = getUniqueArtists(songs);
  for (const artist of artists.slice(0, 30)) {
    tags.add(artist);
    tags.add(`cover ${artist}`);
  }

  // Song tags - deduplicate by normalized title
  const seenTitles = new Set<string>();
  for (const song of songs.slice(0, 20)) {
    const normalizedTitle = normalizeForComparison(song.title);
    if (seenTitles.has(normalizedTitle)) continue;
    seenTitles.add(normalizedTitle);
    tags.add(song.title);
    tags.add(`${song.title} cover`);
  }

  // Convert to array, remove accents, and limit to 500 chars total (YouTube limit)
  const tagArray = [...tags].map(t => removeAccents(t));
  let totalLength = 0;
  const result: string[] = [];

  for (const tag of tagArray) {
    if (totalLength + tag.length + 1 > 480) break; // Leave some buffer
    result.push(tag);
    totalLength += tag.length + 1;
  }

  return result;
}

async function main() {
  const videoId = values.video || positionals[0];
  const songsPath = values.songs || positionals[1];

  if (!videoId) {
    console.error('Error: --video <id> required');
    process.exit(1);
  }

  if (!songsPath) {
    console.error('Error: --songs <path> required');
    process.exit(1);
  }

  if (!existsSync(songsPath)) {
    console.error(`Error: Songs file not found: ${songsPath}`);
    process.exit(1);
  }

  // Load songs
  const data = JSON.parse(readFileSync(songsPath, 'utf-8'));
  const songs: DetectedSong[] = data.songs;
  const duration: number = data.duration || 0;

  if (!songs || songs.length === 0) {
    console.error('Error: No songs found in file');
    process.exit(1);
  }

  // Get unique songs
  const uniqueSongs = getUniqueSongs(songs);

  console.log(`\n📺 YouTube SEO Update`);
  console.log(`   Video: ${videoId}`);
  console.log(`   Songs: ${uniqueSongs.length} unique\n`);

  // Get YouTube client and current video
  const auth = await getYouTubeAuthClient();
  const current = await getVideoDetails(auth, videoId);

  if (!current) {
    console.error(`Error: Video not found: ${videoId}`);
    process.exit(1);
  }

  console.log(`Current title: ${current.title}`);
  console.log(`Current tags: ${current.tags.length}`);

  // Generate SEO content
  const chapters = generateChapters(uniqueSongs);
  const newTitle = values['chapters-only'] ? current.title : generateSEOTitle(uniqueSongs, current.title, duration);
  const newDescription = generateSEODescription(uniqueSongs, chapters, duration, videoId);
  const newTags = values['chapters-only'] ? current.tags : generateSEOTags(uniqueSongs);

  console.log(`\n${'═'.repeat(60)}`);
  console.log('NEW TITLE:');
  console.log(`${newTitle}`);
  console.log(`\n${'═'.repeat(60)}`);
  console.log('NEW DESCRIPTION:');
  console.log(newDescription);
  console.log(`\n${'═'.repeat(60)}`);
  console.log(`NEW TAGS (${newTags.length}):`);
  console.log(newTags.join(', '));
  console.log('═'.repeat(60));

  if (values['dry-run']) {
    console.log('\n(dry-run mode, not uploading)');
    return;
  }

  // Update video
  console.log('\nUpdating video...');
  await updateVideo(auth, videoId, {
    title: newTitle,
    description: newDescription,
    tags: newTags,
  });

  console.log(`\n✅ Video updated successfully!`);
  console.log(`   https://www.youtube.com/watch?v=${videoId}`);
}

main().catch((err) => {
  console.error('Error:', err.message || err);
  process.exit(1);
});
