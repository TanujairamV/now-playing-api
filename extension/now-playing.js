(() => {
  const CONFIG = {
    endpoint: "https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev",
    token: "PASTE_YOUR_INGEST_TOKEN_HERE"
  };

  const STORAGE_KEY = "spotify-now-playing:last-sent";
  const API_PATH = "/api/now-playing";
  let lastPayload = "";
  let sending = false;
  let pending = false;

  const clean = value => typeof value === "string" ? value.trim() : "";

  const spotifyUrl = uri => {
    const value = clean(uri);
    if (!value.startsWith("spotify:track:")) return "";
    return `https://open.spotify.com/track/${value.split(":").pop()}`;
  };

  const imageUrl = value => {
    const image = clean(value);
    if (!image) return "";
    if (/^https?:\/\//i.test(image)) return image;
    if (image.startsWith("spotify:image:")) return `https://i.scdn.co/image/${image.slice("spotify:image:".length)}`;
    if (/^[a-f0-9]{40,}$/i.test(image)) return `https://i.scdn.co/image/${image}`;
    return "";
  };

  const readTrack = state => {
    const track = state?.track;
    const metadata = track?.metadata || {};
    const item = state?.item || {};
    const uri = clean(track?.uri || item?.uri || metadata.entity_uri);
    const name = clean(metadata.title || item.name);
    const artists = Array.isArray(item.artists)
      ? item.artists.map(artist => clean(artist?.name)).filter(Boolean)
      : clean(metadata.artist_name).split(/\s*[,;]\s*/).filter(Boolean);
    const album = clean(metadata.album_title || item.album?.name);
    const cover = imageUrl(
      metadata.image_xlarge_url ||
      metadata.image_large_url ||
      metadata.image_url ||
      item.album?.images?.[0]?.url
    );

    if (!name && !uri) return null;

    return {
      name,
      artists,
      album,
      album_art: cover,
      spotify_url: spotifyUrl(uri) || clean(item.external_urls?.spotify),
      uri
    };
  };

  const send = async () => {
    if (sending) {
      pending = true;
      return;
    }

    const endpoint = clean(CONFIG.endpoint).replace(/\/+$/, "");
    const token = clean(CONFIG.token);

    if (!endpoint.startsWith("https://") || token.includes("PASTE_YOUR_")) return;

    const state = Spicetify.Player.data;
    const track = readTrack(state);
    const payload = {
      is_playing: Boolean(state?.is_playing ?? Spicetify.Player.isPlaying()),
      track,
      updated_at: new Date().toISOString()
    };

    const signature = JSON.stringify({
      is_playing: payload.is_playing,
      track: payload.track
    });

    if (signature === lastPayload) return;

    sending = true;

    try {
      const response = await fetch(`${endpoint}${API_PATH}`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      lastPayload = signature;
      Spicetify.LocalStorage.set(STORAGE_KEY, signature);
    } catch (error) {
      console.error("[Spotify Now Playing]", error);
    } finally {
      sending = false;
      if (pending) {
        pending = false;
        send();
      }
    }
  };

  const initialize = () => {
    if (!window.Spicetify?.Player || !window.Spicetify?.LocalStorage) {
      setTimeout(initialize, 300);
      return;
    }

    lastPayload = Spicetify.LocalStorage.get(STORAGE_KEY) || "";
    Spicetify.Player.addEventListener("songchange", send);
    Spicetify.Player.addEventListener("onplaypause", send);
    send();
    console.info("[Spotify Now Playing] Extension active");
  };

  initialize();
})();
