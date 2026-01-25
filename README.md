<div align="center">

# Twitch Toolkit

**Turn your streams into content. Automate the boring stuff.**

[![Bun](https://img.shields.io/badge/Bun-1.0+-f9f1e1?logo=bun&logoColor=black)](https://bun.sh)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0+-3178c6?logo=typescript&logoColor=white)](https://typescriptlang.org)
[![Twitch](https://img.shields.io/badge/Twitch_API-Helix-9146ff?logo=twitch&logoColor=white)](https://dev.twitch.tv)
[![YouTube](https://img.shields.io/badge/YouTube_API-v3-ff0000?logo=youtube&logoColor=white)](https://developers.google.com/youtube)

[![DeepSeek](https://img.shields.io/badge/LLM-DeepSeek-4f46e5)](https://deepseek.com)
[![Ollama](https://img.shields.io/badge/LLM-Ollama-000000?logo=ollama)](https://ollama.ai)
[![OpenAI](https://img.shields.io/badge/LLM-OpenAI-412991?logo=openai&logoColor=white)](https://openai.com)
[![Whisper](https://img.shields.io/badge/STT-Whisper-74aa9c)](https://github.com/openai/whisper)

[![FFmpeg](https://img.shields.io/badge/Video-FFmpeg-007808?logo=ffmpeg&logoColor=white)](https://ffmpeg.org)
[![yt--dlp](https://img.shields.io/badge/Download-yt--dlp-ff0000)](https://github.com/yt-dlp/yt-dlp)
[![License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[Scorer](#-scorer) · [Bot](#-bot) · [Packages](#-packages) · [Setup](#-quick-start)

</div>

---

## The Problem

You stream for hours. Great moments happen. Chat goes wild. Then... nothing. Those highlights are buried in a 4-hour VOD that nobody will watch.

Meanwhile, you're supposed to:
- Watch your own stream to find clips
- Create content for TikTok, Shorts, Reels
- Keep chat entertained when you're focused on the game
- Remember inside jokes and community lore

**That's a second job.**

## The Solution

A toolkit that does the tedious work:

| Tool | What it does |
|------|-------------|
| **Scorer** | Watches your VOD, finds the highlights, extracts clips |
| **Bot** | Your AI sidekick in chat - with YOUR personality |
| **Social** | Formats clips for every platform *(coming soon)* |

All powered by LLMs that actually understand context, not just audio peaks.

---

## Stack

| Layer | Tech |
|-------|------|
| Runtime | Bun |
| Language | TypeScript |
| LLMs | DeepSeek, Ollama, Groq, OpenAI, OpenRouter |
| Transcription | FluidAudio (Whisper) |
| Video | yt-dlp + ffmpeg |
| APIs | Twitch Helix, YouTube Data v3, Brave Search |

---

## 🎯 Scorer

**Find highlights without watching the whole stream.**

The scorer transcribes your VOD, chunks it into segments, and asks an LLM to rate each one. High-energy moments, funny bits, clutch plays - it finds them all.

```bash
# Score a YouTube VOD
bun run score VIDEO_ID

# Score a local recording
bun run score --local ~/stream-2024-01-20.mp4

# Extract the top 5 clips
bun run extract-clips VIDEO_ID --top=5
```

### How it works

```
VOD → Audio → Transcription → Chunks → LLM Scoring → Ranked Highlights → Clips
```

1. Downloads audio from YouTube (or uses local file)
2. Transcribes with Whisper via FluidAudio
3. Splits into 2-minute chunks with context overlap
4. LLM rates each chunk (1-10) with reasoning
5. Merges adjacent high-scoring segments
6. Extracts clips with ffmpeg

### Lyrics Detection

For music streams - automatically detects when you're playing vs talking:

```bash
bun run detect-lyrics VIDEO_ID
```

Outputs a song log with timestamps, so your highlights are actual commentary, not copyright strikes waiting to happen.

---

## 🤖 Bot

**A chat bot that sounds like YOU, not a robot.**

Most bots feel generic. This one learns your channel's vibe:
- Your speech patterns and catchphrases
- Inside jokes the community knows
- How to treat regulars vs new viewers
- What topics to avoid

### Personality System

Two files define your bot:

**`config/personality.json`** - Who is the bot?
```json
{
  "name": "StreamBot",
  "backstory": "The streamer's witty AI sidekick",
  "tone": "friendly with a bit of sass",
  "catchphrases": ["Let's go!", "Big plays only"],
  "specialUsers": {
    "top_supporter": "VIP treatment, always hype them up"
  }
}
```

**`context/CHANNEL.md`** - What's this channel about?
```markdown
# The Streamer
Variety streamer focusing on indie games

# The Vibe
Chill gaming with active chat interaction

# Inside Jokes
- "The run" = that one failed speedrun attempt
- Fridge check = when streamer forgets to eat
```

### Commands

| Command | What it does |
|---------|-------------|
| `@Bot <question>` | Ask anything, get a response in character |
| `@Bot busca <query>` | Web search + LLM synthesis |
| `!mismensajes` | Check your remaining message quota |
| `!clip` | Create a clip (mods/VIPs only) |
| `!resumen` | Generate stream summary (broadcaster only) |

### Tier System

Rate limits based on subscriber tier - your regulars get more access:

| Tier | Messages | Searches |
|------|----------|----------|
| T3 / VIP / Mod | Unlimited | 150 |
| T2 | 60 | 10 |
| T1 | 30 | 0 |
| Non-sub | 0 | 0 |

---

## 📦 Packages

Reusable modules for building your own tools.

### @toolkit/llm

LLM abstraction with cache and retry built-in.

```typescript
import { createProvider } from '@toolkit/llm';

const llm = createProvider('deepseek', {
  apiKey: process.env.DEEPSEEK_API_KEY
});

const response = await llm.complete(
  'Summarize this chat log',
  'You are a helpful assistant'
);
```

**Providers:** `ollama` · `deepseek` · `groq` · `openai` · `openrouter`

### @toolkit/api

Twitch and YouTube integrations.

```typescript
import { TwitchApi, downloadYouTubeAudio } from '@toolkit/api';

// Download VOD audio
await downloadYouTubeAudio('dQw4w9WgXcQ', './audio');

// Create a clip
const api = new TwitchApi({ clientId, accessToken });
const clip = await api.createClip('channel_name');
```

### @toolkit/shared

Common utilities.

```typescript
import { formatTime, withRetry } from '@toolkit/shared';

formatTime(3661);  // "01:01:01"

await withRetry(() => flakeyApiCall(), {
  maxRetries: 3,
  retryableStatuses: [429, 503]
});
```

---

## 🚀 Quick Start

### Prerequisites

- [Bun](https://bun.sh) 1.0+
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) - YouTube downloads
- [ffmpeg](https://ffmpeg.org) - Video processing
- LLM: [Ollama](https://ollama.ai) (local) or API key (DeepSeek recommended - cheap & good)

### Install

```bash
git clone https://github.com/your/twitch-toolkit
cd twitch-toolkit
bun install
```

### Configure

```bash
cp .env.example .env
```

Edit `.env`:
```bash
# Required for scorer
LLM_PROVIDER=deepseek
DEEPSEEK_API_KEY=sk-xxx

# Required for bot
TWITCH_CLIENT_ID=xxx
TWITCH_CLIENT_SECRET=xxx
TWITCH_CHANNEL=your_channel
TWITCH_BOT_USERNAME=your_bot

# Optional
BRAVE_API_KEY=xxx  # For web search
DISCORD_WEBHOOK_URL=xxx  # Clip notifications
```

### Authenticate

```bash
# YouTube (for scorer)
cd apps/scorer && bun run setup-auth

# Twitch (for bot)
cd apps/bot && bun run auth
```

### Run

```bash
# Score a VOD
bun run score VIDEO_ID

# Start the bot
cd apps/bot && bun run start
```

---

## 🏗️ Project Structure

```
twitch-toolkit/
├── apps/
│   ├── scorer/        # VOD analysis & clip extraction
│   ├── bot/           # Twitch chat bot
│   └── socialmedia/   # Coming soon
├── packages/
│   ├── llm/           # LLM providers
│   ├── api/           # Platform APIs
│   └── shared/        # Common utilities
└── .env               # Your secrets
```

---

## Development

```bash
# Type check everything
bun run typecheck

# Run all tests
bun test

# Dev mode (auto-reload)
cd apps/bot && bun run dev
```

---

## License

MIT - Do whatever you want.

---

<div align="center">

**Built for streamers who'd rather stream than edit.**

</div>
