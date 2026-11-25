import { createServerFn } from "@tanstack/react-start";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/twitch";

async function helix<T>(path: string): Promise<T> {
  const lovable = process.env["LOVABLE_API_KEY"];
  const twitch = process.env["TWITCH_API_KEY"];
  if (!lovable) throw new Error("LOVABLE_API_KEY is not configured");
  if (!twitch) throw new Error("TWITCH_API_KEY is not configured");
  const res = await fetch(`${GATEWAY_URL}/${path}`, {
    headers: { Authorization: `Bearer ${lovable}`, "X-Connection-Api-Key": twitch },
  });
  if (!res.ok) {
    const body = await res.text();
    console.error(`Twitch request failed [${res.status}]: ${body}`);
    throw new Error(`Twitch request failed [${res.status}]: ${body}`);
  }
  return (await res.json()) as T;
}

export interface Stream {
  id: string; user_id: string; user_login: string; user_name: string;
  game_id: string; game_name: string; title: string; viewer_count: number;
  language: string; thumbnail_url: string; started_at: string; tags?: string[];
  profile_image_url?: string | undefined;
}
export interface Game { id: string; name: string; box_art_url: string }

export const getStreams = createServerFn({ method: "GET" })
  .inputValidator((i: { gameId?: string | undefined; language?: string | undefined; after?: string | undefined; logins?: string[] }) => i)
  .handler(async ({ data }) => {
    const q = new URLSearchParams({ first: "40" });
    if (data.gameId) q.set("game_id", data.gameId);
    if (data.language) q.set("language", data.language);
    if (data.after) q.set("after", data.after);
    for (const l of data.logins ?? []) q.append("user_login", l);
    const r = await helix<{ data: Stream[]; pagination: { cursor?: string } }>(`streams?${q}`);
    const ids = r.data.map((s) => s.user_id);
    if (ids.length) {
      const uq = new URLSearchParams();
      ids.forEach((id) => uq.append("id", id));
      const u = await helix<{ data: { id: string; profile_image_url: string }[] }>(`users?${uq}`);
      const map = new Map(u.data.map((x) => [x.id, x.profile_image_url]));
      r.data.forEach((s) => (s.profile_image_url = map.get(s.user_id)));
    }
    return { streams: r.data, cursor: r.pagination.cursor ?? null };
  });

export const getTopGames = createServerFn({ method: "GET" }).handler(async () => {
  const r = await helix<{ data: Game[] }>("games/top?first=30");
  return r.data;
});

export const findGame = createServerFn({ method: "GET" })
  .inputValidator((i: { query: string }) => i)
  .handler(async ({ data }) => {
    const r = await helix<{ data: { id: string; name: string; box_art_url: string }[] }>(
      `search/categories?first=5&query=${encodeURIComponent(data.query)}`,
    );
    return r.data[0] ?? null;
  });

export const getChannelDetails = createServerFn({ method: "GET" })
  .inputValidator((i: { userId: string }) => i)
  .handler(async ({ data }) => {
    const id = encodeURIComponent(data.userId);
    const [user, channel, videos, clips, schedule] = await Promise.all([
      helix<{ data: { id: string; login: string; display_name: string; description: string; profile_image_url: string; offline_image_url: string; created_at: string; broadcaster_type: string }[] }>(`users?id=${id}`),
      helix<{ data: { game_name: string; title: string; tags: string[]; broadcaster_language: string }[] }>(`channels?broadcaster_id=${id}`),
      helix<{ data: { id: string; title: string; url: string; thumbnail_url: string; duration: string; created_at: string; view_count: number }[] }>(`videos?user_id=${id}&first=12&type=archive`),
      helix<{ data: { id: string; title: string; url: string; thumbnail_url: string; view_count: number; duration: number }[] }>(`clips?broadcaster_id=${id}&first=12`),
      helix<{ data: { segments: { id: string; start_time: string; title: string; category: { name: string } | null }[] | null } }>(`schedule?broadcaster_id=${id}&first=5`).catch(() => null),
    ]);
    let followers: number | null = null;
    try {
      followers = (await helix<{ total: number }>(`channels/followers?broadcaster_id=${id}&first=1`)).total;
    } catch { followers = null; }
    // Social links: Twitch has no Helix endpoint for panels; extract URLs from the real bio.
    const bio = user.data[0]?.description ?? "";
    const links = Array.from(new Set(bio.match(/https?:\/\/[^\s)]+/g) ?? []));
    return {
      user: user.data[0] ?? null,
      channel: channel.data[0] ?? null,
      videos: videos.data,
      clips: clips.data,
      schedule: schedule?.data.segments ?? [],
      followers,
      links,
    };
  });

/** Creates a Twitch clip of the last ~30s of a live stream, as the connected Twitch account (needs clips:edit). */
export const createClip = createServerFn({ method: "POST" })
  .inputValidator((i: { broadcasterId: string }) => {
    if (!/^\d+$/.test(i.broadcasterId)) throw new Error("Invalid broadcaster");
    return i;
  })
  .handler(async ({ data }) => {
    const lovable = process.env["LOVABLE_API_KEY"];
    const twitch = process.env["TWITCH_API_KEY"];
    if (!lovable || !twitch) throw new Error("Twitch is not connected");
    const res = await fetch(`${GATEWAY_URL}/clips?broadcaster_id=${data.broadcasterId}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${lovable}`, "X-Connection-Api-Key": twitch },
    });
    const body = await res.text();
    if (!res.ok) {
      console.error(`Clip failed [${res.status}]: ${body}`);
      if (res.status === 401 || res.status === 403) return { ok: false as const, error: "The connected Twitch account can't make clips yet (it needs clip permission)." };
      if (res.status === 404) return { ok: false as const, error: "This channel doesn't allow clips right now." };
      return { ok: false as const, error: `Twitch couldn't make the clip [${res.status}].` };
    }
    const j = JSON.parse(body) as { data: { id: string; edit_url: string }[] };
    const c = j.data[0];
    if (!c) return { ok: false as const, error: "Twitch returned no clip." };
    return { ok: true as const, id: c.id, editUrl: c.edit_url, url: `https://clips.twitch.tv/${c.id}` };
  });
