# Pending Scripts

## fetch-channel-data.ts

Create a script that uses the Twitch API to automatically fill in:

### community.json
- `mods`: GET /moderation/moderators
- `vips`: GET /channels/vips
- `subs`: GET /subscriptions (top subs by months)
- `gifters`: Parse subgift events from chat or use an extension

### context/CHANNEL.md
- Streamer name: GET /users
- Channel description: GET /channels
- Usual category/game: GET /channels
- Schedule: GET /schedule

### Intended Usage
```bash
bun run scripts/fetch-channel-data.ts --channel teseo
```

The script should:
1. Authenticate with existing tokens
2. Make API calls
3. Merge with existing data (don't overwrite manual customization)
4. Save the updated files
