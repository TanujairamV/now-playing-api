# Spotify Now Playing

A Spicetify extension that publishes your current Spotify track to Cloudflare Workers KV. It exposes a public JSON endpoint and a generated SVG card that you can embed in a GitHub README.

## Features

- Reads the current Spotify track from Spicetify.
- Publishes track name, artists, album, cover art, Spotify URL and URI.
- Updates on track changes and play/pause changes.
- Stores the latest state in Cloudflare Workers KV.
- Exposes public JSON at `/api/now-playing`.
- Generates a README-ready SVG at `/now-playing.svg`.
- Protects writes with a bearer token while keeping reads public.
- Clears stale KV data automatically after seven days without updates.

## Architecture

```text
Spotify Desktop
    |
    v
Spicetify extension
    |
    | POST /api/now-playing
    | Authorization: Bearer <INGEST_TOKEN>
    v
Cloudflare Worker
    |
    v
Cloudflare Workers KV
    |
    +---- GET /api/now-playing
    |
    +---- GET /now-playing.svg
```

## Requirements

- Spotify desktop application
- Spicetify CLI installed and working
- Node.js 20 or newer
- A Cloudflare account
- Wrangler CLI access through `npx`

## 1. Deploy the Cloudflare Worker

Open a terminal and enter the worker directory:

```bash
cd worker
npm install
npx wrangler login
```

Create the KV namespace:

```bash
npx wrangler kv namespace create NOW_PLAYING
```

Copy the namespace ID printed by Wrangler. Open `worker/wrangler.jsonc` and replace:

```json
"id": "REPLACE_WITH_KV_NAMESPACE_ID"
```

with the actual namespace ID.

Generate a strong ingestion token:

```bash
openssl rand -hex 32
```

Save the generated value temporarily. Add it to the Worker as a secret:

```bash
npx wrangler secret put INGEST_TOKEN
```

Paste the generated token when prompted.

Deploy:

```bash
npm run deploy
```

Wrangler prints your Worker URL, for example:

```text
https://spotify-now-playing.YOUR-SUBDOMAIN.workers.dev
```

Check the health endpoint:

```bash
curl https://YOUR-WORKER-URL/health
```

Expected response:

```json
{
  "ok": true,
  "service": "spotify-now-playing"
}
```

Check the public JSON endpoint:

```bash
curl https://YOUR-WORKER-URL/api/now-playing
```

It initially returns an idle state.

## 2. Configure the Spicetify extension

Edit `extension/now-playing.js`.

Set the Worker URL:

```javascript
endpoint: "https://YOUR-WORKER-URL"
```

Set the exact same token you used for `INGEST_TOKEN`:

```javascript
token: "YOUR_GENERATED_INGEST_TOKEN"
```

Keep this configured extension file private. Do not commit it to a public GitHub repository because it contains the write token.

Install the extension:

```bash
mkdir -p ~/.config/spicetify/Extensions
cp extension/now-playing.js ~/.config/spicetify/Extensions/now-playing.js
spicetify config extensions now-playing.js
spicetify apply
```

Restart Spotify if the extension does not load immediately.

Start playing a track. The extension sends an update when the current track changes and when playback is paused or resumed.

## 3. Verify the JSON

Run:

```bash
curl -s https://YOUR-WORKER-URL/api/now-playing | jq
```

Example response:

```json
{
  "is_playing": true,
  "track": {
    "name": "Blinding Lights",
    "artists": [
      "The Weeknd"
    ],
    "album": "After Hours",
    "album_art": "https://i.scdn.co/image/...",
    "spotify_url": "https://open.spotify.com/track/...",
    "uri": "spotify:track:..."
  },
  "updated_at": "2026-12-16T18:00:00.000Z"
}
```

The actual values come from your Spotify playback session.

When there is no current track, the JSON uses `track: null`. When a track is paused, its metadata remains available and `is_playing` becomes `false`.

## 4. Embed the SVG in your GitHub README

The Worker generates the SVG directly from the latest KV data:

```markdown
![Spotify Now Playing](https://YOUR-WORKER-URL/now-playing.svg)
```

You can also open the SVG URL directly in a browser.

The SVG is generated on request and cached for 30 seconds. GitHub may apply its own image caching, so a README image is not guaranteed to change immediately.

## 5. API reference

### Public: current track JSON

```http
GET /api/now-playing
```

No authentication required.

### Public: generated SVG

```http
GET /now-playing.svg
```

No authentication required.

### Protected: publish playback state

```http
POST /api/now-playing
Authorization: Bearer YOUR_INGEST_TOKEN
Content-Type: application/json
```

Payload:

```json
{
  "is_playing": true,
  "track": {
    "name": "Track name",
    "artists": ["Artist name"],
    "album": "Album name",
    "album_art": "https://i.scdn.co/image/example",
    "spotify_url": "https://open.spotify.com/track/example",
    "uri": "spotify:track:example"
  }
}
```

### Health check

```http
GET /health
```

## 6. Updating the Worker

After changing `worker/src/index.js`:

```bash
cd worker
npm run deploy
```

## 7. Updating the extension

After changing the extension:

```bash
cp extension/now-playing.js ~/.config/spicetify/Extensions/now-playing.js
spicetify apply
```

## 8. Troubleshooting

### The extension does not appear to run

Check the extension is enabled:

```bash
spicetify config extensions
```

Then reapply:

```bash
spicetify apply
```

Open Spotify DevTools with `Ctrl+Shift+I` and inspect the console for `[Spotify Now Playing]` messages.

### The JSON remains empty

Verify that:

- Spotify is playing a track.
- The extension URL has no trailing path; use the Worker base URL.
- The extension token matches the Worker `INGEST_TOKEN`.
- The extension is enabled in Spicetify.
- The Worker has the `NOW_PLAYING` KV binding.

### The Worker returns 401

Set the Worker secret again:

```bash
cd worker
npx wrangler secret put INGEST_TOKEN
```

Use the same value in the local extension file, then restart Spotify.

### The cover image is missing

Spotify's internal metadata format can change. The extension tries the available large, medium and standard image metadata fields, then falls back to the item album image where available.

## Security and privacy

The JSON and SVG endpoints are intentionally public. Anyone who knows the Worker URL can see the current track metadata.

The write endpoint requires a bearer token. The token is stored in the local Spicetify extension, so anyone who can read that local file can obtain it. Never commit the configured extension file or token to a public repository.

This project only publishes basic track metadata. It does not publish playback progress, listening history, account details or device information.
