// YouTube SEO utilities - extracted for testability

export interface UniqueSong {
  title: string;
  artist: string;
  startTime: number;
}

export interface DetectedSongInput {
  title: string;
  artists: string[];
  startTime: number;
  endTime: number;
  confidence: number;
}

/**
 * Format seconds to timestamp (HH:MM:SS or MM:SS)
 */
export function formatTimestamp(seconds: number): string {
  const totalSecs = Math.floor(seconds);
  const h = Math.floor(totalSecs / 3600);
  const m = Math.floor((totalSecs % 3600) / 60);
  const s = totalSecs % 60;

  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * Format duration to human readable (Xh Ymin or Y min)
 */
export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) {
    return `${h}h ${m}min`;
  }
  return `${m} min`;
}

/**
 * Truncate text to max length without cutting words
 */
export function truncateAtWord(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;

  const truncated = text.slice(0, maxLength);
  const lastSpace = Math.max(truncated.lastIndexOf(' '), truncated.lastIndexOf('\n'));

  if (lastSpace > maxLength * 0.8) {
    return text.slice(0, lastSpace).trimEnd();
  }

  return truncated;
}

/**
 * Normalize text for comparison (lowercase, trim, remove accents)
 */
export function normalizeForComparison(text: string): string {
  return text.toLowerCase().trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Pick the best version of a name (prefer capitalized, longer version)
 */
export function pickBestName(existing: string, candidate: string): string {
  const existingUpper = (existing.match(/[A-Z]/g) || []).length;
  const candidateUpper = (candidate.match(/[A-Z]/g) || []).length;

  if (candidateUpper > existingUpper) return candidate;
  if (existingUpper > candidateUpper) return existing;

  return candidate.length > existing.length ? candidate : existing;
}

/**
 * Get unique songs from detected songs, deduplicating by normalized title+artist
 */
export function getUniqueSongs(songs: DetectedSongInput[]): UniqueSong[] {
  const songMap = new Map<string, UniqueSong>();
  const sorted = [...songs].sort((a, b) => a.startTime - b.startTime);

  for (const song of sorted) {
    const artist = song.artists[0] || 'Unknown';
    const normalizedKey = `${normalizeForComparison(song.title)}|${normalizeForComparison(artist)}`;

    if (songMap.has(normalizedKey)) {
      const existing = songMap.get(normalizedKey)!;
      existing.title = pickBestName(existing.title, song.title);
      existing.artist = pickBestName(existing.artist, artist);
    } else {
      songMap.set(normalizedKey, {
        title: song.title,
        artist: artist,
        startTime: song.startTime,
      });
    }
  }

  return [...songMap.values()].sort((a, b) => a.startTime - b.startTime);
}

/**
 * Get unique artists from songs
 */
export function getUniqueArtists(songs: UniqueSong[]): string[] {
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

/**
 * Generate chapters string from songs
 */
export function generateChapters(songs: UniqueSong[]): string {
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

/**
 * Generate SEO optimized title
 */
export function generateSEOTitle(songs: UniqueSong[], currentTitle: string, duration: number): string {
  const songCount = songs.length;

  // Get artists sorted by popularity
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

  const sortedArtists = [...artistCounts.values()]
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return b.count - a.count;
    })
    .map(a => a.bestName);

  const popularSongs = songs
    .filter(s => TOP_SONGS.some(ts => normalizeForComparison(s.title).includes(ts)))
    .sort((a, b) => a.title.length - b.title.length)
    .slice(0, 4)
    .map(s => s.title);

  const topSongs = popularSongs.length >= 2
    ? popularSongs
    : songs.slice().sort((a, b) => a.title.length - b.title.length).slice(0, 3).map(s => s.title);

  const topTwoArtists = sortedArtists.slice(0, 2);
  let songsForTitle = topSongs.slice(0, 3);
  let artistsForTitle = topTwoArtists;

  let title = `Covers de ${artistsForTitle.join(', ')} y más | ${songsForTitle.join(', ')} | ${songCount} temas en directo`;

  if (title.length > 100 && songsForTitle.length > 2) {
    songsForTitle = topSongs.slice(0, 2);
    title = `Covers de ${artistsForTitle.join(', ')} y más | ${songsForTitle.join(', ')} | ${songCount} temas en directo`;
  }

  if (title.length > 100) {
    artistsForTitle = [topTwoArtists[0]];
    title = `Covers de ${artistsForTitle[0]} y más | ${songsForTitle.join(', ')} | ${songCount} temas en directo`;
  }

  return truncateAtWord(title, 100);
}

/**
 * Generate SEO tags
 */
export function generateSEOTags(songs: UniqueSong[]): string[] {
  const tags = new Set<string>();

  const baseTags = [
    'covers', 'covers en español', 'covers acústicos', 'música en vivo',
    'directo', 'live music', 'acoustic covers', 'guitarra', 'guitar',
    'cantautor', 'singer songwriter',
  ];
  baseTags.forEach(t => tags.add(t));

  const artists = getUniqueArtists(songs);
  for (const artist of artists.slice(0, 30)) {
    tags.add(artist);
    tags.add(`cover ${artist}`);
  }

  const seenTitles = new Set<string>();
  for (const song of songs.slice(0, 20)) {
    const normalizedTitle = normalizeForComparison(song.title);
    if (seenTitles.has(normalizedTitle)) continue;
    seenTitles.add(normalizedTitle);
    tags.add(song.title);
    tags.add(`${song.title} cover`);
  }

  const tagArray = [...tags];
  let totalLength = 0;
  const result: string[] = [];

  for (const tag of tagArray) {
    if (totalLength + tag.length + 1 > 480) break;
    result.push(tag);
    totalLength += tag.length + 1;
  }

  return result;
}
