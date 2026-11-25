export type Command =
  | { type: "next" } | { type: "prev" } | { type: "feed" } | { type: "random" }
  | { type: "channel" } | { type: "vods" } | { type: "clips" } | { type: "links" }
  | { type: "openTwitch" } | { type: "pause" } | { type: "mute" }
  | { type: "clip" } | { type: "volume"; dir: "up" | "down" } | { type: "help" }
  | { type: "whatsOn" } | { type: "close" } | { type: "settings" } | { type: "discover" }
  | { type: "game"; query: string } | { type: "language"; code: string }
  | { type: "maxViewers"; value: number } | { type: "followed" }
  | { type: "unknown"; text: string };

const LANGS: Record<string, string> = {
  spanish: "es", español: "es", english: "en", french: "fr", german: "de", portuguese: "pt",
  japanese: "ja", korean: "ko", italian: "it", russian: "ru", chinese: "zh", turkish: "tr", polish: "pl",
};

/** Strips the wake word ("hey anomalyxis", "anomaly", ...) and filler so commands parse cleanly. */
export function stripWake(raw: string): { text: string; woke: boolean } {
  const t = raw.toLowerCase().trim().replace(/[.!?,]/g, "");
  const m = t.match(/^(?:hey |ok |okay )?(?:anomalyxis|anomalixis|anomaly ?x?is|anomaly|nomaly\w*)\s*/);
  const rest = m ? t.slice(m[0].length) : t;
  return { text: rest.replace(/^(please|can you|could you|i want to|i wanna|let's)\s+/, "").trim(), woke: !!m };
}

export function parseCommand(raw: string): Command {
  const t = stripWake(raw).text;
  const num = t.match(/(fewer|less|under|below)\s+than\s+([\d,.]+\s*k?)|(under|below)\s+([\d,.]+\s*k?)/);
  if (num) {
    const s = (num[2] ?? num[4] ?? "0").replace(/[,\s]/g, "");
    const v = s.endsWith("k") ? parseFloat(s) * 1000 : parseInt(s, 10);
    return { type: "maxViewers", value: v };
  }
  for (const [name, code] of Object.entries(LANGS)) if (t.includes(`in ${name}`) || t.includes(`${name} streams`)) return { type: "language", code };
  if (/\b(make|create|take|save|record)\b.*\bclip\b|^clip( (it|that|this))?$|clip (it|that|this)/.test(t)) return { type: "clip" };
  if (/\b(help|what can you do|commands)\b/.test(t)) return { type: "help" };
  if (/what('s| is) (on|playing|this)|who is (this|playing)/.test(t)) return { type: "whatsOn" };
  if (/(volume|sound) up|louder|turn (it )?up/.test(t)) return { type: "volume", dir: "up" };
  if (/(volume|sound) down|quieter|turn (it )?down|lower/.test(t)) return { type: "volume", dir: "down" };
  if (/\b(random|surprise me|shuffle)\b/.test(t)) return { type: "random" };
  if (/\b(next|skip|swipe up)\b/.test(t)) return { type: "next" };
  if (/(return|go back|back) to (the )?(live )?feed|^feed$|home/.test(t)) return { type: "feed" };
  if (/\b(previous|back|prev|swipe down)\b/.test(t)) return { type: "prev" };
  if (/\b(close|hide|dismiss)\b/.test(t)) return { type: "close" };
  if (/settings|setup|calibrat/.test(t)) return { type: "settings" };
  if (/discover|categor|browse/.test(t)) return { type: "discover" };
  if (/followed|following/.test(t)) return { type: "followed" };
  if (/past (broadcast|stream)|vods?|videos/.test(t)) return { type: "vods" };
  if (/clips?|highlights?/.test(t)) return { type: "clips" };
  if (/social|links?|website/.test(t)) return { type: "links" };
  if (/on twitch|original|visit/.test(t)) return { type: "openTwitch" };
  if (/channel|profile|bio|info/.test(t)) return { type: "channel" };
  if (/pause|resume|play|stop/.test(t)) return { type: "pause" };
  if (/mute|unmute|sound/.test(t)) return { type: "mute" };
  const g = t.match(/(?:show me|find|show|search|play|watch)\s+(?:live\s+)?(.+?)\s*(?:streams?|streamers?|games?)?$/);
  if (g?.[1]) {
    const q = g[1].replace(/\b(live|streams?|streamers?|some)\b/g, "").trim();
    if (q) return { type: "game", query: q === "gaming" ? "" : q };
  }
  return { type: "unknown", text: raw };
}
