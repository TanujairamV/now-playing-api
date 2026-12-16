const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type"
};

const SVG_HEADERS = {
  "Content-Type": "image/svg+xml; charset=utf-8",
  "Cache-Control": "public, max-age=30, s-maxage=30",
  "Access-Control-Allow-Origin": "*"
};

const EMPTY_STATE = {
  is_playing: false,
  track: null,
  updated_at: null
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data, null, 2), {
    status,
    headers: JSON_HEADERS
  });

const escapeXml = value =>
  String(value ?? "").replace(/[<>&'"]/g, character => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "'": "&apos;",
    '"': "&quot;"
  })[character]);

const truncate = (value, max) => {
  const text = String(value ?? "");
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

const renderSvg = state => {
  const track = state.track;
  const title = track?.name || "Nothing playing";
  const artist = track?.artists?.join(", ") || "Spotify is idle";
  const album = track?.album || "";
  const cover = track?.album_art || "";
  const playing = Boolean(state.is_playing);
  const status = playing ? "NOW PLAYING" : track ? "PAUSED" : "NOT LISTENING";
  const safeCover = /^https:\/\/[a-z0-9.-]+\/[^\s"'<>]*$/i.test(cover) ? cover : "";
  const coverMarkup = safeCover
    ? `<image href="${escapeXml(safeCover)}" x="22" y="22" width="116" height="116" preserveAspectRatio="xMidYMid slice" clip-path="url(#coverClip)"/>`
    : `<rect x="22" y="22" width="116" height="116" rx="12" fill="#252525"/><text x="80" y="91" text-anchor="middle" font-size="32" fill="#1ed760">♫</text>`;

  const target = track?.spotify_url && /^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]+/.test(track.spotify_url)
    ? track.spotify_url
    : "";

  const content = `
    <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="560" height="160" viewBox="0 0 560 160" role="img" aria-label="${escapeXml(`${status}: ${title} by ${artist}`)}">
      <defs>
        <clipPath id="coverClip"><rect x="22" y="22" width="116" height="116" rx="12"/></clipPath>
        <linearGradient id="background" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#171717"/><stop offset="1" stop-color="#242424"/></linearGradient>
      </defs>
      <rect width="560" height="160" rx="18" fill="url(#background)" stroke="#343434"/>
      ${coverMarkup}
      <circle cx="166" cy="36" r="5" fill="${playing ? "#1ed760" : "#999999"}"/>
      <text x="180" y="40" font-family="Arial, sans-serif" font-size="11" font-weight="700" letter-spacing="1.5" fill="${playing ? "#1ed760" : "#b7b7b7"}">${status}</text>
      <text x="162" y="76" font-family="Arial, sans-serif" font-size="19" font-weight="700" fill="#ffffff">${escapeXml(truncate(title, 36))}</text>
      <text x="162" y="101" font-family="Arial, sans-serif" font-size="14" fill="#d0d0d0">${escapeXml(truncate(artist, 48))}</text>
      <text x="162" y="124" font-family="Arial, sans-serif" font-size="12" fill="#929292">${escapeXml(truncate(album, 48))}</text>
      <text x="538" y="143" text-anchor="end" font-family="Arial, sans-serif" font-size="10" fill="#777777">SPOTIFY NOW PLAYING</text>
      ${target ? `<a href="${escapeXml(target)}" target="_blank"><rect x="150" y="18" width="390" height="120" fill="transparent"/></a>` : ""}
    </svg>
  `;

  return new Response(content, { headers: SVG_HEADERS });
};

const validPayload = payload => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  if (typeof payload.is_playing !== "boolean") return false;
  if (payload.track === null) return true;
  const track = payload.track;
  if (!track || typeof track !== "object" || Array.isArray(track)) return false;
  if (typeof track.name !== "string" || track.name.length > 300) return false;
  if (!Array.isArray(track.artists) || track.artists.length > 20) return false;
  if (!track.artists.every(artist => typeof artist === "string" && artist.length <= 200)) return false;
  if (typeof track.album !== "string" || track.album.length > 300) return false;
  if (typeof track.album_art !== "string" || track.album_art.length > 2048) return false;
  if (typeof track.spotify_url !== "string" || track.spotify_url.length > 500) return false;
  if (typeof track.uri !== "string" || track.uri.length > 300) return false;
  return true;
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: JSON_HEADERS });
    }

    if (request.method === "GET" && path === "/health") {
      return json({ ok: true, service: "spotify-now-playing" });
    }

    if (request.method === "GET" && path === "/api/now-playing") {
      const stored = await env.NOW_PLAYING.get("current", "json");
      return json(stored || EMPTY_STATE);
    }

    if (request.method === "GET" && path === "/now-playing.svg") {
      const stored = await env.NOW_PLAYING.get("current", "json");
      return renderSvg(stored || EMPTY_STATE);
    }

    if (request.method === "POST" && path === "/api/now-playing") {
      const authorization = request.headers.get("Authorization") || "";
      if (!env.INGEST_TOKEN || authorization !== `Bearer ${env.INGEST_TOKEN}`) {
        return json({ error: "Unauthorized" }, 401);
      }

      const contentLength = Number(request.headers.get("Content-Length") || 0);
      if (contentLength > 16384) return json({ error: "Payload too large" }, 413);

      let payload;
      try {
        payload = await request.json();
      } catch {
        return json({ error: "Invalid JSON" }, 400);
      }

      if (!validPayload(payload)) return json({ error: "Invalid payload" }, 400);

      const normalized = {
        is_playing: payload.is_playing,
        track: payload.track,
        updated_at: new Date().toISOString()
      };

      await env.NOW_PLAYING.put("current", JSON.stringify(normalized), {
        expirationTtl: 604800
      });

      return json({ ok: true, updated_at: normalized.updated_at });
    }

    return json({ error: "Not found" }, 404);
  }
};
