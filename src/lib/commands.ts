export type Command =
  | { type: "next" } | { type: "prev" } | { type: "feed" }
  | { type: "channel" } | { type: "vods" } | { type: "clips" } | { type: "links" } | { type: "chat" }
  | { type: "openTwitch" } | { type: "pause" } | { type: "mute" }
  | { type: "center"; position: "auto" | "left" | "middle" | "right" }
  | { type: "game"; query: string } | { type: "language"; code: string }
  | { type: "maxViewers"; value: number } | { type: "followed" }
  | { type: "unknown"; text: string };

const LANGS: Record<string, string> = {
  spanish: "es", español: "es", english: "en", french: "fr", german: "de", portuguese: "pt",
  japanese: "ja", korean: "ko", italian: "it", russian: "ru", chinese: "zh", turkish: "tr", polish: "pl",
};

export function parseCommand(raw: string): Command {
  const t = raw.toLowerCase().trim().replace(/[.!?]/g, "");
  const num = t.match(/(fewer|less|under|below)\s+than\s+([\d,.]+\s*k?)|(under|below)\s+([\d,.]+\s*k?)/);
  if (num) {
    const s = (num[2] ?? num[4] ?? "0").replace(/[,\s]/g, "");
    const v = s.endsWith("k") ? parseFloat(s) * 1000 : parseInt(s, 10);
    return { type: "maxViewers", value: v };
  }
  for (const [name, code] of Object.entries(LANGS)) if (t.includes(`in ${name}`) || t.includes(`${name} streams`)) return { type: "language", code };
  if (/\bnext\b/.test(t)) return { type: "next" };
  if (/\b(previous|back|prev)\b/.test(t) && !t.includes("feed")) return { type: "prev" };
  if (/(return|go back|back) to (the )?(live )?feed|^feed$|home/.test(t)) return { type: "feed" };
  if (/followed|following/.test(t)) return { type: "followed" };
  if (/past (broadcast|stream)|vods?|videos/.test(t)) return { type: "vods" };
  if (/clips?|highlights?/.test(t)) return { type: "clips" };
  if (/social|links?|website/.test(t)) return { type: "links" };
  if (/\bchat\b/.test(t)) return { type: "chat" };
  if (/center|frame|focus/.test(t)) {
    if (/left/.test(t)) return { type: "center", position: "left" };
    if (/right/.test(t)) return { type: "center", position: "right" };
    if (/middle|mid/.test(t)) return { type: "center", position: "middle" };
    return { type: "center", position: "auto" };
  }
  if (/on twitch|original|visit/.test(t)) return { type: "openTwitch" };
  if (/channel|profile|bio|info/.test(t)) return { type: "channel" };
  if (/pause|resume|play/.test(t)) return { type: "pause" };
  if (/mute|unmute|sound/.test(t)) return { type: "mute" };
  const g = t.match(/(?:show me|find|show|search)\s+(?:live\s+)?(.+?)\s+(?:streams?|streamers?|games?)?$/);
  if (g?.[1]) {
    const q = g[1].replace(/\b(live|streams?|streamers?)\b/g, "").trim();
    if (q) return { type: "game", query: q === "gaming" ? "" : q };
  }
  return { type: "unknown", text: raw };
}
