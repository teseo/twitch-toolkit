# Scripts pendientes

## fetch-channel-data.ts

Crear un script que use la API de Twitch para rellenar automáticamente:

### community.json
- `mods`: GET /moderation/moderators
- `vips`: GET /channels/vips
- `subs`: GET /subscriptions (top subs por meses)
- `gifters`: Parsear eventos de subgift del chat o usar extensión

### context/CHANNEL.md
- Nombre del streamer: GET /users
- Descripción del canal: GET /channels
- Categoría/juego habitual: GET /channels
- Schedule: GET /schedule

### Uso previsto
```bash
bun run scripts/fetch-channel-data.ts --channel teseo
```

El script debe:
1. Autenticarse con los tokens existentes
2. Hacer las llamadas a la API
3. Mergear con datos existentes (no sobrescribir personalización manual)
4. Guardar los ficheros actualizados
