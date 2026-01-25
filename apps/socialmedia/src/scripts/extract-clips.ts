#!/usr/bin/env bun
// CLI: Extract video clips from highlights

import { parseArgs } from 'util';
import { existsSync } from 'fs';
import { resolve } from 'path';
import { readHighlights, extractClips } from '../clip-extractor';
import { hashString, getFilenameWithoutExt, expandHome } from '@toolkit/shared';

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    local: { type: 'string', short: 'l' },
    video: { type: 'string', short: 'v' },
    highlights: { type: 'string', short: 'H' },
    top: { type: 'string', default: '5' },
    padding: { type: 'string', default: '5' },
    help: { type: 'boolean', short: 'h', default: false },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(`
Usage: bun run extract-clips <videoId> [options]
       bun run extract-clips --local <path> [options]

Options:
  --local, -l <path>       Local video file
  --video, -v <path>       Video file to extract from (if different from local)
  --highlights, -H <path>  Path to highlights JSON (default: data/highlights/<id>.json)
  --top <n>                Number of top clips to extract (default: 5)
  --padding <n>            Seconds of padding around clip (default: 5)
  --help, -h               Show this help
`);
  process.exit(0);
}

function generateIdFromFilename(filePath: string): string {
  const absolutePath = resolve(expandHome(filePath));
  const filename = getFilenameWithoutExt(absolutePath);
  const hash = hashString(absolutePath);

  const slug = filename
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);

  return `${slug}_${hash.slice(0, 8)}`;
}

async function main() {
  let videoId: string;
  let videoPath: string;

  if (values.local) {
    const absolutePath = resolve(expandHome(values.local));
    videoId = generateIdFromFilename(absolutePath);
    videoPath = values.video ? resolve(expandHome(values.video)) : absolutePath;
    console.log(`Extracting clips for: ${absolutePath.split('/').pop()}`);
  } else if (positionals[0]) {
    videoId = positionals[0];
    videoPath = values.video || `data/videos/${videoId}.mp4`;
    console.log(`Extracting clips for YouTube video: ${videoId}`);
  } else {
    console.error('Error: Provide a video ID or use --local <path>');
    process.exit(1);
  }

  // Read highlights
  const highlightsPath = values.highlights;
  const result = highlightsPath
    ? readHighlights(videoId, highlightsPath.replace(`/${videoId}.json`, ''))
    : readHighlights(videoId);

  if (!result || result.highlights.length === 0) {
    console.error('Error: No highlights found. Run scorer first.');
    console.error(`Expected: data/highlights/${videoId}.json`);
    process.exit(1);
  }

  // Check video exists
  if (!existsSync(videoPath)) {
    console.error(`Error: Video file not found: ${videoPath}`);
    console.error('Use --video to specify the video path');
    process.exit(1);
  }

  console.log(`Found ${result.highlights.length} highlights`);
  console.log(`Video: ${videoPath}\n`);

  // Extract clips
  const clipPaths = await extractClips(videoPath, result.highlights, {
    top: parseInt(values.top || '5', 10),
    padding: parseInt(values.padding || '5', 10),
  });

  console.log(`\nExtracted ${clipPaths.length} clips`);
}

main().catch(console.error);
