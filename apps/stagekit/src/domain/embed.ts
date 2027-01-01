// Turns a URL someone copied from a video or music service, or from Instagram, into the service's embed player. Only the
// user's URL is stored; everything about the iframe is derived here, from parts matched one by one, so
// nothing but a provider's own player can end up in the src.

// Written as the iframe's style: video keeps its shape, audio players have a fixed height. A player that
// tells the page how tall it is takes `untilMeasured` before that.
export type EmbedSize = { aspectRatio: "16 / 9" } | { aspectRatio: "9 / 16"; maxWidth: number } | { height: number } | { untilMeasured: number };

type Player = { src: string; size: EmbedSize };

type Provider = {
  name: string;
  // What the player may do inside its iframe.
  allow: string;
  hosts: readonly string[];
  // null for a page of the service that has no player.
  player: (url: URL, path: string[]) => Player | null;
};

// "videoseries" and "live_stream" are as long as a video id, but name other players.
const YOUTUBE_ID = /^(?!videoseries$|live_stream$)[A-Za-z0-9_-]{11}$/;

// "90", "90s" or "1h2m3s", as seconds.
function startSeconds(value: string | null): number {
  const match = value?.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (!match) return 0;
  const [, hours = 0, minutes = 0, seconds = 0] = match;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

function youtube(url: URL, path: string[]): Player | null {
  const [first, second, ...rest] = path;
  let id: string | null | undefined;
  let short = false;
  if (url.hostname === "youtu.be") {
    if (second === undefined) id = first;
  } else if (first === "watch" && second === undefined) {
    id = url.searchParams.get("v");
  } else if (url.hostname !== "music.youtube.com" && (first === "shorts" || first === "embed" || first === "live") && rest.length === 0) {
    id = second;
    short = first === "shorts";
  }
  if (!id || !YOUTUBE_ID.test(id)) return null;
  const start = startSeconds(url.searchParams.get("t") ?? url.searchParams.get("start"));
  return {
    src: `https://www.youtube-nocookie.com/embed/${id}${start ? `?start=${start}` : ""}`,
    size: short ? { aspectRatio: "9 / 16", maxWidth: 320 } : { aspectRatio: "16 / 9" },
  };
}

const SPOTIFY_HEIGHTS: Record<string, number> = { track: 152, episode: 152, album: 352, playlist: 352, show: 352, artist: 352 };

function spotify(_url: URL, path: string[]): Player | null {
  // Shared links carry the sharer's language: /intl-ja/track/...
  const [type, id, ...rest] = /^intl-[a-z]{2}(-[a-z]{2})?$/i.test(path[0] ?? "") ? path.slice(1) : path;
  if (!type || !Object.hasOwn(SPOTIFY_HEIGHTS, type) || !id || !/^[A-Za-z0-9]{22}$/.test(id) || rest.length > 0) return null;
  return { src: `https://open.spotify.com/embed/${type}/${id}`, size: { height: SPOTIFY_HEIGHTS[type]! } };
}

function appleMusic(url: URL, path: string[]): Player | null {
  // /<country>/<type>/<name, which may be left out>/<id>
  const [country, type, ...rest] = path;
  const id = rest.at(-1);
  if (!country || !/^[a-z]{2}$/.test(country) || !id || rest.length > 2) return null;
  const isPlaylist = type === "playlist";
  if (!isPlaylist && type !== "album" && type !== "song") return null;
  if (!(isPlaylist ? /^pl\.[A-Za-z0-9_-]+$/ : /^\d+$/).test(id)) return null;
  // A song picked out of an album is the album's URL with ?i=.
  const track = type === "album" ? url.searchParams.get("i") : null;
  const song = track !== null && /^\d+$/.test(track) ? track : null;
  return {
    src: `https://embed.music.apple.com/${path.join("/")}${song ? `?i=${song}` : ""}`,
    size: { height: song || type === "song" ? 175 : 450 },
  };
}

// First path segments that are SoundCloud's own pages, and second ones that are lists on a profile.
const SOUNDCLOUD_PAGES = new Set(["discover", "you", "search", "charts", "upload", "settings", "messages", "notifications", "stream", "tags", "pages"]);
const SOUNDCLOUD_TABS = new Set(["sets", "tracks", "popular-tracks", "albums", "reposts", "likes", "followers", "following", "comments"]);

function soundcloud(_url: URL, path: string[]): Player | null {
  const [user, second, third, ...rest] = path;
  if (!user || !second || rest.length > 0 || SOUNDCLOUD_PAGES.has(user)) return null;
  const set = second === "sets" && third !== undefined;
  if (!set && (third !== undefined || SOUNDCLOUD_TABS.has(second))) return null;
  const page = encodeURIComponent(`https://soundcloud.com/${path.join("/")}`);
  return { src: `https://w.soundcloud.com/player/?url=${page}&visual=false`, size: { height: set ? 450 : 166 } };
}

// First path segments that are Instagram's own pages, which a profile's name cannot be.
const INSTAGRAM_PAGES = new Set(["about", "accounts", "api", "archive", "challenge", "developer", "direct", "directory", "download", "emails", "explore", "legal", "p", "popular", "reel", "reels", "s", "share", "stories", "tv", "web"]);

function instagram(_url: URL, path: string[]): Player | null {
  const isName = (name = "") => /^[A-Za-z0-9_.]{1,30}$/.test(name) && !INSTAGRAM_PAGES.has(name.toLowerCase());
  const [first] = path;
  if (path.length === 1 && isName(first)) return { src: `https://www.instagram.com/${first}/embed/`, size: { untilMeasured: 430 } };
  // A post is also at /<name>/p/<id>.
  const [type, id, ...rest] = isName(first) ? path.slice(1) : path;
  if ((type !== "p" && type !== "reel" && type !== "reels") || !id || !/^[A-Za-z0-9_-]{5,64}$/.test(id) || rest.length > 0) return null;
  return { src: `https://www.instagram.com/${type === "p" ? "p" : "reel"}/${id}/embed/`, size: { untilMeasured: 560 } };
}

// The height an Instagram embed posts to the page around it, or null for its other messages.
export function measuredHeight(message: unknown): number | null {
  if (typeof message !== "string") return null;
  try {
    const { type, details } = JSON.parse(message);
    const height = type === "MEASURE" ? details.height : 0;
    return Number.isFinite(height) && height > 0 ? Math.min(Math.ceil(height), 3000) : null;
  } catch {
    return null;
  }
}

const PROVIDERS = {
  youtube: {
    name: "YouTube",
    allow: "encrypted-media; picture-in-picture; fullscreen",
    hosts: ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com"],
    player: youtube,
  },
  spotify: { name: "Spotify", allow: "encrypted-media", hosts: ["open.spotify.com"], player: spotify },
  appleMusic: { name: "Apple Music", allow: "encrypted-media", hosts: ["music.apple.com"], player: appleMusic },
  soundcloud: { name: "SoundCloud", allow: "encrypted-media", hosts: ["soundcloud.com", "www.soundcloud.com", "m.soundcloud.com"], player: soundcloud },
  instagram: {
    name: "Instagram",
    allow: "encrypted-media; picture-in-picture; fullscreen",
    hosts: ["instagram.com", "www.instagram.com", "m.instagram.com"],
    player: instagram,
  },
} satisfies Record<string, Provider>;

export type EmbedProviderId = keyof typeof PROVIDERS;

export type Embed = Player & { provider: EmbedProviderId; name: string; allow: string };

export const EMBED_SERVICE_NAMES = Object.values(PROVIDERS).map((provider) => provider.name);

// null when the URL is not a page one of the providers can play.
export function parseEmbed(value: string): Embed | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  for (const [provider, { name, allow, hosts, player }] of Object.entries(PROVIDERS) as [EmbedProviderId, Provider][]) {
    if (!hosts.includes(url.hostname)) continue;
    const found = player(url, url.pathname.split("/").filter(Boolean));
    return found && { provider, name, allow, ...found };
  }
  return null;
}
