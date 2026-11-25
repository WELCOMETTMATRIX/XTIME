import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getStreams, getTopGames, findGame, getChannelDetails, type Stream, type Game } from "@/lib/twitch.functions";
import { Tracker, mapGaze, type Calib, type Frame, type Gesture } from "@/lib/tracking";
import { parseCommand } from "@/lib/commands";
import { TwitchPlayer, type PlayerHandle } from "@/components/sv/TwitchPlayer";
import { TwitchChat } from "@/components/sv/TwitchChat";
import { detectStreamerFocus } from "@/lib/autoCenter";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Anomalyxis Live — Browse Twitch live with your eyes and hands" },
      { name: "description", content: "A vertical Twitch live feed you control with eye tracking, hand gestures and voice commands." },
      { property: "og:title", content: "Anomalyxis Live — Hands-free Twitch" },
      { property: "og:description", content: "Swipe Twitch lives with your eyes and hands, TikTok style." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: StreamVision,
});

type Panel = null | "channel" | "vods" | "clips" | "links" | "discover" | "settings";
type Details = Awaited<ReturnType<typeof getChannelDetails>>;
interface Filters { gameId?: string | undefined; gameName?: string | undefined; language?: string | undefined; maxViewers?: number | undefined }
const DEFAULT_CALIB: Calib = { minX: 0.3, maxX: 0.7, minY: 0.35, maxY: 0.65 };
const fmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : `${n}`);

function StreamVision() {
  const fetchStreams = useServerFn(getStreams);
  const fetchGames = useServerFn(getTopGames);
  const fetchGame = useServerFn(findGame);
  const fetchDetails = useServerFn(getChannelDetails);

  const [streams, setStreams] = useState<Stream[]>([]);
  const [idx, setIdx] = useState(0);
  const [dir, setDir] = useState<"up" | "down">("up");
  const [cursor, setCursor] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [panel, setPanel] = useState<Panel>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [log, setLog] = useState<{ who: "you" | "jarvis"; text: string }[]>([{ who: "jarvis", text: "Hi, I'm Anomalyxis. Tap me and say “next” or “find Fortnite streams”." }]);
  const [cmd, setCmd] = useState("");
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [focus, setFocus] = useState<{ x: number; label: string }>({ x: 0.5, label: "Center" });
  const [aiOpen, setAiOpen] = useState(false);
  const swipeRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const wheelRef = useRef(0);

  // tracking
  const camRef = useRef<HTMLVideoElement>(null);
  const tracker = useRef<Tracker | null>(null);
  const [trackOn, setTrackOn] = useState(false);
  const [trackErr, setTrackErr] = useState<string | null>(null);
  const [eyesOn, setEyesOn] = useState(true);
  const [handsOn, setHandsOn] = useState(true);
  const [paused, setPausedTrack] = useState(false);
  const [dwell, setDwell] = useState(1200);
  const [zone, setZone] = useState(0.12);
  const [pinchSens, setPinchSens] = useState(0.35);
  const [blinkConfirm, setBlinkConfirm] = useState(true);
  const [calib, setCalib] = useState<Calib>(DEFAULT_CALIB);
  const [calibStep, setCalibStep] = useState<number | null>(null);
  const [hud, setHud] = useState<{ x: number; y: number; src: "eye" | "hand" | null; progress: number; gesture: Gesture; fps: number; face: boolean; hands: number; zone: string | null }>({ x: 0.5, y: 0.5, src: null, progress: 0, gesture: "none", fps: 0, face: false, hands: 0, zone: null });
  const playerRef = useRef<PlayerHandle>(null);
  const seen = useRef(new Set<string>());

  const current = streams[idx] ?? null;
  const visible = useCallback((list: Stream[], f: Filters) => list.filter((s) => !f.maxViewers || s.viewer_count < f.maxViewers), []);

  const load = useCallback(async (f: Filters, append: boolean, after?: string | null) => {
    setLoading(true); setError(null);
    try {
      let res = await fetchStreams({ data: { gameId: f.gameId, language: f.language, after: after ?? undefined } });
      // for low-viewer requests, page deeper to find small channels
      let pages = 0;
      while (f.maxViewers && visible(res.streams, f).length < 5 && res.cursor && pages < 6) {
        res = await fetchStreams({ data: { gameId: f.gameId, language: f.language, after: res.cursor } }); pages++;
      }
      const fresh = visible(res.streams, f).filter((s) => !seen.current.has(s.id));
      fresh.forEach((s) => seen.current.add(s.id));
      setStreams((prev) => (append ? [...prev, ...fresh] : fresh));
      if (!append) setIdx(0);
      setCursor(res.cursor);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not reach Twitch"); }
    finally { setLoading(false); }
  }, [fetchStreams, visible]);

  useEffect(() => { void load({}, false); void fetchGames().then(setGames).catch(() => {}); }, [load, fetchGames]);
  useEffect(() => { if (streams.length && idx >= streams.length - 3 && cursor && !loading) void load(filters, true, cursor); }, [idx, streams.length, cursor, loading, filters, load]);
  useEffect(() => { setDetails(null); if (current) void fetchDetails({ data: { userId: current.user_id } }).then(setDetails).catch(() => {}); }, [current?.user_id, fetchDetails]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!current) return;
    let cancelled = false;
    setFocus({ x: 0.5, label: "Framing…" });
    void detectStreamerFocus(current.thumbnail_url, current.game_name).then((res) => {
      if (!cancelled) setFocus({ x: res.focusX, label: res.label });
    });
    return () => { cancelled = true; };
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyFilters = useCallback((f: Filters) => { seen.current.clear(); setFilters(f); setPanel(null); void load(f, false); }, [load]);
  const next = useCallback(() => { setDir("up"); setIdx((i) => Math.min(i + 1, Math.max(streams.length - 1, 0))); }, [streams.length]);
  const prev = useCallback(() => { setDir("down"); setIdx((i) => Math.max(i - 1, 0)); }, []);
  const openTwitch = useCallback(() => { if (current) window.open(`https://twitch.tv/${current.user_login}`, "_blank", "noopener"); }, [current]);
  const say = (text: string) => {
    setLog((l) => [...l.slice(-6), { who: "jarvis", text }]);
    try { const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; window.speechSynthesis.cancel(); window.speechSynthesis.speak(u); } catch { /* no voice */ }
  };

  const run = useCallback(async (text: string) => {
    setLog((l) => [...l.slice(-6), { who: "you", text }]);
    const c = parseCommand(text);
    switch (c.type) {
      case "next": next(); return say("Next streamer.");
      case "prev": prev(); return say("Previous streamer.");
      case "feed": applyFilters({}); return say("Back to the live feed.");
      case "channel": setPanel("channel"); return say("Opening channel profile.");
      case "vods": setPanel("vods"); return say("Showing past broadcasts.");
      case "clips": setPanel("clips"); return say("Showing clips.");
      case "links": setPanel("links"); return say("Showing social links.");
      case "chat": setChatOpen((o) => !o); setPanel(null); return say("Toggled live chat.");
      case "center": {
        if (c.position === "left") { setFocus({ x: 0.12, label: "Left cam" }); return say("Centered on the left."); }
        if (c.position === "right") { setFocus({ x: 0.88, label: "Right cam" }); return say("Centered on the right."); }
        if (c.position === "middle") { setFocus({ x: 0.5, label: "Center" }); return say("Centered in the middle."); }
        if (current) void detectStreamerFocus(current.thumbnail_url, current.game_name).then((r) => setFocus({ x: r.focusX, label: r.label }));
        return say("Auto-centering the streamer.");
      }
      case "openTwitch": openTwitch(); return say("Opened on Twitch.");
      case "pause": playerRef.current?.togglePause(); return say("Toggled playback.");
      case "mute": setMuted(playerRef.current?.toggleMute() ?? true); return say("Toggled sound.");
      case "language": applyFilters({ ...filters, language: c.code, maxViewers: undefined }); return say(`Streams in “${c.code}”.`);
      case "maxViewers": applyFilters({ ...filters, maxViewers: c.value }); return say(`Streams under ${fmt(c.value)} viewers.`);
      case "followed": return say("Followed channels need you to sign in with your own Twitch account, which isn't set up yet.");
      case "game": {
        if (!c.query) { applyFilters({}); return say("Showing top live streams."); }
        const g = await fetchGame({ data: { query: c.query } });
        if (!g) return say(`I couldn't find “${c.query}” on Twitch.`);
        applyFilters({ gameId: g.id, gameName: g.name }); return say(`Live ${g.name} streams.`);
      }
      default: return say("I didn't catch that. Try “next”, “show clips”, or “find Minecraft streams”.");
    }
  }, [next, prev, applyFilters, openTwitch, filters, fetchGame]);

  const listen = () => {
    type SR = { lang: string; start(): void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void };
    const W = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const SR = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!SR) return say("Voice isn't supported in this browser — type instead.");
    const r = new SR(); r.lang = "en-US";
    r.onresult = (e) => { const t = e.results[0]?.[0]?.transcript; if (t) void run(t); };
    r.onend = () => setListening(false); setListening(true); r.start();
  };

  // keyboard fallback
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "ArrowDown" || e.key === "j") next();
      else if (e.key === "ArrowUp" || e.key === "k") prev();
      else if (e.key === "i") setPanel((p) => (p === "channel" ? null : "channel"));
      else if (e.key === "v") setPanel("vods");
      else if (e.key === "Escape") setPanel(null);
      else if (e.key === " ") { e.preventDefault(); playerRef.current?.togglePause(); }
      else if (e.key === "m") setMuted(playerRef.current?.toggleMute() ?? true);
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [next, prev]);

  // ---------- unified interaction engine ----------
  const act = useRef({ next, prev, setPanel, panel, dwell, zone, calib, paused, blinkConfirm, calibStep });
  act.current = { next, prev, setPanel, panel, dwell, zone, calib, paused, blinkConfirm, calibStep };
  const calibSamples = useRef<{ x: number; y: number }[]>([]);
  const eng = useRef({ target: null as Element | null, since: 0, zoneSince: 0, zoneName: "", lastG: "none" as Gesture, gSince: 0, blinkSince: 0, cooldown: 0, sx: 0.5, sy: 0.5 });

  const onFrame = useCallback((f: Frame) => {
    const a = act.current, e = eng.current, now = performance.now();
    if (a.calibStep !== null && f.gazeRaw) calibSamples.current.push(f.gazeRaw);
    const hand = f.hands[0];
    let src: "eye" | "hand" | null = null; let px = e.sx, py = e.sy;
    if (hand && (hand.gesture === "point" || hand.gesture === "pinch")) { src = "hand"; px = hand.x; py = hand.y; }
    else if (f.gazeRaw) { src = "eye"; const g = mapGaze(f.gazeRaw, a.calib); px = g.x; py = g.y; }
    const k = src === "hand" ? 0.5 : 0.15; e.sx += (px - e.sx) * k; e.sy += (py - e.sy) * k;
    const gesture = hand?.gesture ?? "none";
    let progress = 0; let zoneName: string | null = null;
    if (!a.paused && a.calibStep === null && src) {
      const el = document.elementFromPoint(e.sx * window.innerWidth, e.sy * window.innerHeight)?.closest("[data-gaze]") ?? null;
      if (el !== e.target) { e.target?.classList.remove("gaze-hot"); el?.classList.add("gaze-hot"); e.target = el; e.since = now; }
      const fire = (fn: () => void) => { if (now > e.cooldown) { fn(); e.cooldown = now + 700; e.since = now; e.zoneSince = now; } };
      // gesture edges
      if (gesture !== e.lastG) { e.lastG = gesture; e.gSince = now;
        if (gesture === "pinch" && e.target) fire(() => (e.target as HTMLElement).click());
        if (gesture === "fist") fire(() => a.setPanel(a.panel === "channel" ? null : "channel"));
        if (gesture === "victory") fire(() => a.setPanel("vods"));
      }
      if (gesture === "palm" && now - e.gSince > 700) { fire(() => playerRef.current?.togglePause()); e.gSince = now + 99999; }
      if (f.swipe === "up") fire(a.next); if (f.swipe === "down") fire(a.prev);
      if (f.swipe === "left") fire(() => a.setPanel(null)); if (f.swipe === "right") fire(() => a.setPanel("channel"));
      // long, deliberate blink confirms; normal blinks (<400ms) ignored
      if (f.blinkClosed) { if (!e.blinkSince) e.blinkSince = now; } else {
        if (e.blinkSince && now - e.blinkSince > 450 && a.blinkConfirm && e.target) fire(() => (e.target as HTMLElement).click());
        e.blinkSince = 0;
      }
      if (src === "eye" && !f.blinkClosed) {
        if (e.target) { progress = Math.min(1, (now - e.since) / a.dwell); if (progress >= 1) fire(() => (e.target as HTMLElement).click()); }
        else if (!a.panel) {
          zoneName = e.sy > 1 - a.zone ? "next" : e.sy < a.zone ? "prev" : e.sx < a.zone ? "close" : e.sx > 1 - a.zone ? "info" : null;
          if (zoneName !== e.zoneName) { e.zoneName = zoneName ?? ""; e.zoneSince = now; }
          if (zoneName) { progress = Math.min(1, (now - e.zoneSince) / a.dwell);
            if (progress >= 1) fire(zoneName === "next" ? a.next : zoneName === "prev" ? a.prev : zoneName === "info" ? () => a.setPanel("channel") : () => a.setPanel(null)); }
        }
      }
    }
    setHud({ x: e.sx, y: e.sy, src, progress, gesture, fps: f.fps, face: f.face, hands: f.hands.length, zone: zoneName });
  }, []);

  const startTracking = async () => {
    if (!camRef.current) return; setTrackErr(null);
    try { const t = new Tracker(camRef.current); t.onFrame = onFrame; t.eyes = eyesOn; t.hands = handsOn; t.pinchSens = pinchSens; tracker.current = t; await t.start(); setTrackOn(true); }
    catch (e) { setTrackErr(e instanceof Error ? e.message : "Camera unavailable"); tracker.current = null; }
  };
  const stopTracking = () => { tracker.current?.stop(); tracker.current = null; setTrackOn(false); };
  useEffect(() => { if (tracker.current) { tracker.current.eyes = eyesOn; tracker.current.hands = handsOn; tracker.current.pinchSens = pinchSens; } }, [eyesOn, handsOn, pinchSens]);
  useEffect(() => () => tracker.current?.stop(), []);

  // calibration: center, left, right, top, bottom — 1.2s each
  const CAL = [[0.5, 0.5], [0.05, 0.5], [0.95, 0.5], [0.5, 0.05], [0.5, 0.95]] as const;
  useEffect(() => {
    if (calibStep === null) return;
    const res: { x: number; y: number }[] = [];
    let step = 0; calibSamples.current = [];
    const id = setInterval(() => {
      const s = calibSamples.current.slice(10); const n = s.length || 1;
      res[step] = { x: s.reduce((a, b) => a + b.x, 0) / n, y: s.reduce((a, b) => a + b.y, 0) / n };
      calibSamples.current = []; step++;
      if (step >= CAL.length) { clearInterval(id); setCalibStep(null);
        const [, l, r, t, b] = res; if (l && r && t && b) setCalib({ minX: l.x, maxX: r.x, minY: t.y, maxY: b.y }); say("Eye calibration complete.");
      } else setCalibStep(step);
    }, 1400);
    return () => clearInterval(id);
  }, [calibStep === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const filterLabel = [filters.gameName, filters.language?.toUpperCase(), filters.maxViewers ? `<${fmt(filters.maxViewers)}` : null].filter(Boolean).join(" · ") || "Top live";

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-background text-foreground font-body">
      <div className="pointer-events-none absolute inset-0 bg-[image:var(--gradient-ambient)]" />

      {/* Vertical 9:16 stage */}
      <section className="absolute inset-0 flex items-center justify-center md:py-4">
        <div className="relative h-full w-full overflow-hidden bg-card md:aspect-[9/16] md:w-auto md:rounded-3xl md:border md:border-border md:shadow-[var(--shadow-glow)]">
          <TwitchPlayer ref={playerRef} channel={current?.user_login ?? null} focusX={focus.x} onPlayingChange={setPlaying} />
          {/* swipe surface (TikTok style) — lets clicks through when paused/gated so Twitch's Start Watching & Play buttons work */}
          <div
            className={`absolute inset-0 z-[5] touch-none ${playing ? "" : "pointer-events-none"}`}
            onPointerDown={(e) => { swipeRef.current = { x: e.clientX, y: e.clientY, t: Date.now() }; }}
            onPointerUp={(e) => {
              const s = swipeRef.current; swipeRef.current = null; if (!s) return;
              const dx = e.clientX - s.x, dy = e.clientY - s.y;
              if (Math.max(Math.abs(dx), Math.abs(dy)) < 40) { playerRef.current?.togglePause(); return; }
              if (Math.abs(dy) > Math.abs(dx)) { if (dy < 0) next(); else prev(); }
              else if (dx < 0) setPanel("channel"); else setPanel(null);
            }}
            onWheel={(e) => { const n = Date.now(); if (n - wheelRef.current < 700 || Math.abs(e.deltaY) < 30) return; wheelRef.current = n; if (e.deltaY > 0) next(); else prev(); }}
          />
          {!current && (
            <div className="absolute inset-0 z-[6] grid place-items-center p-6 text-center font-display tracking-widest text-muted-foreground">
              {loading ? "SCANNING TWITCH…" : error ? <span className="text-destructive">{error}</span> : "No live streams match this filter."}
            </div>
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[6] h-56 bg-gradient-to-t from-background/90 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 top-0 z-[6] h-24 bg-gradient-to-b from-background/80 to-transparent" />

          {/* Top bar */}
          <header className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <div className="flex min-w-0 items-center gap-1.5">
              <button data-gaze onClick={() => setPanel("discover")} className="glass truncate rounded-full px-3 py-1 text-xs font-mono">
                {filterLabel} · {streams.length ? idx + 1 : 0}/{streams.length}
              </button>
              {current && (
                <button
                  data-gaze
                  title="Cycle streamer framing"
                  onClick={() => setFocus((f) => f.x < 0.35 ? { x: 0.5, label: "Center" } : f.x < 0.65 ? { x: 0.88, label: "Right cam" } : { x: 0.12, label: "Left cam" })}
                  className="glass shrink-0 rounded-full px-2.5 py-1 text-[10px] font-mono text-primary"
                >
                  ◎ {focus.label}
                </button>
              )}
            </div>
            {trackOn ? (
              <div className="flex gap-1.5">
                <button data-gaze onClick={() => setPausedTrack((p) => !p)} className="btn-hud">{paused ? "▶" : "❚❚"}</button>
                <button data-gaze onClick={stopTracking} className="btn-hud">Cam ✕</button>
              </div>
            ) : <button onClick={startTracking} className="btn-hud-primary whitespace-nowrap">👁 ✋ Enable</button>}
          </header>

          {/* Stream info */}
          {current && (
            <div
              key={current.id}
              className={`absolute bottom-0 left-0 right-20 z-10 touch-none p-4 pb-[max(1rem,env(safe-area-inset-bottom))] ${dir === "up" ? "animate-slide-up" : "animate-slide-down"}`}
              onPointerDown={(e) => { swipeRef.current = { x: e.clientX, y: e.clientY, t: Date.now() }; }}
              onPointerUp={(e) => {
                const s = swipeRef.current; swipeRef.current = null; if (!s) return;
                const dy = e.clientY - s.y;
                if (Math.abs(dy) >= 40) { if (dy < 0) next(); else prev(); }
              }}
            >
              <button data-gaze onClick={() => setPanel("channel")} className="font-display text-lg font-bold">@{current.user_name}</button>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span className="rounded bg-live px-1.5 py-0.5 font-bold text-live-foreground">LIVE</span>
                <span>{fmt(current.viewer_count)} watching</span><span>·</span><span className="truncate">{current.game_name}</span>
              </div>
              <p className="mt-1.5 line-clamp-2 text-sm">{current.title}</p>
            </div>
          )}

          {/* Right action column */}
          <nav className="absolute bottom-20 right-2 z-20 flex flex-col items-center gap-2">
            {current?.profile_image_url && (
              <button data-gaze onClick={() => setPanel("channel")}><img src={current.profile_image_url} alt="" className="h-11 w-11 rounded-full ring-2 ring-primary" /></button>
            )}
            <RailBtn label={playing ? "Pause" : "Play"} icon={playing ? "❚❚" : "▶"} onClick={() => playerRef.current?.togglePause()} />
            <RailBtn label="Chat" icon="💬" onClick={() => { setPanel(null); setChatOpen((o) => !o); }} />
            <RailBtn label="Info" icon="ⓘ" onClick={() => setPanel(panel === "channel" ? null : "channel")} />
            <RailBtn label="Past" icon="⏪" onClick={() => setPanel("vods")} />
            <RailBtn label="Clips" icon="✂" onClick={() => setPanel("clips")} />
            <RailBtn label="Links" icon="🔗" onClick={() => setPanel("links")} />
            <RailBtn label={muted ? "Muted" : "Sound"} icon={muted ? "🔇" : "🔊"} onClick={() => setMuted(playerRef.current?.toggleMute() ?? true)} />
            <RailBtn label="Setup" icon="⚙" onClick={() => setPanel("settings")} />
          </nav>
        </div>
      </section>

      {/* Camera PiP */}
      <div className={`glass fixed left-3 top-14 z-30 w-28 overflow-hidden rounded-xl md:left-6 md:top-6 md:w-56 ${trackOn ? "" : "hidden"}`}>
        <video ref={camRef} muted playsInline className="aspect-video w-full -scale-x-100 object-cover" />
        <div className="flex justify-between px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
          <span className={hud.face ? "text-primary" : "text-destructive"}>👁{hud.face ? "OK" : "—"}</span>
          <span className={hud.hands ? "text-primary" : ""}>✋{hud.hands}</span>
          <span className="uppercase text-primary">{hud.gesture}</span>
        </div>
      </div>
      {trackErr && <div className="glass fixed inset-x-3 top-14 z-30 rounded-xl p-3 text-sm text-destructive">{trackErr}</div>}

      {/* ANOMALYXIS bubble */}
      {aiOpen && (
        <div className="glass fixed bottom-24 right-3 z-40 w-[min(22rem,calc(100vw-1.5rem))] rounded-3xl p-4 animate-slide-up md:right-6">
          <div className="mb-2 font-display text-xs tracking-[0.35em] text-primary">ANOMALYXIS</div>
          <div className="max-h-48 space-y-1.5 overflow-y-auto text-sm">
            {log.slice(-4).map((m, i) => <div key={i} className={m.who === "jarvis" ? "text-foreground" : "text-right text-muted-foreground"}>{m.text}</div>)}
          </div>
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (cmd.trim()) void run(cmd); setCmd(""); }}>
            <input value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="Or type a command…" className="min-w-0 flex-1 rounded-full border border-input bg-input/30 px-3 py-2 text-sm outline-none focus:border-primary" />
          </form>
        </div>
      )}
      <button
        data-gaze
        aria-label="Talk to Anomalyxis"
        onClick={() => { setAiOpen(true); listen(); }}
        onContextMenu={(e) => { e.preventDefault(); setAiOpen((o) => !o); }}
        className={`ai-bubble fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-3 z-40 md:right-6 ${listening ? "ai-bubble-listening" : ""}`}
      >
        <span className="sr-only">Anomalyxis</span>
      </button>
      {aiOpen && <button onClick={() => setAiOpen(false)} className="fixed bottom-6 right-20 z-40 text-xs text-muted-foreground md:right-24">hide</button>}

      {/* Panels: bottom sheet */}
      {chatOpen && current && <TwitchChat channel={current.user_login} onClose={() => setChatOpen(false)} />}
      {panel && (
        <div className="glass fixed inset-x-0 bottom-0 z-30 max-h-[75dvh] overflow-y-auto rounded-t-3xl p-5 animate-slide-up md:inset-x-auto md:left-1/2 md:w-[32rem] md:-translate-x-1/2">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-muted-foreground/40" />
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-lg font-bold uppercase tracking-widest text-primary">{panel === "vods" ? "past streams" : panel}</h2>
            <button data-gaze onClick={() => setPanel(null)} className="btn-hud">✕</button>
          </div>
          {panel !== "settings" && panel !== "discover" && (
            <div className="mb-4 flex gap-2 overflow-x-auto">
              {(["channel", "vods", "clips", "links"] as const).map((p) => <button key={p} data-gaze onClick={() => setPanel(p)} className={`btn-hud shrink-0 ${panel === p ? "border-primary text-primary" : ""}`}>{p === "vods" ? "past" : p}</button>)}
            </div>
          )}
          {panel === "settings" ? (
            <Settings {...{ eyesOn, setEyesOn, handsOn, setHandsOn, dwell, setDwell, zone, setZone, pinchSens, setPinchSens, blinkConfirm, setBlinkConfirm }} onCalibrate={() => { if (!trackOn) return say("Enable the camera first."); setPanel(null); setCalibStep(0); }} />
          ) : panel === "discover" ? (
            <div className="grid grid-cols-3 gap-2">
              <button data-gaze onClick={() => applyFilters({})} className="btn-hud col-span-3">All top live streams</button>
              {games.map((g) => (
                <button key={g.id} data-gaze onClick={() => applyFilters({ ...filters, gameId: g.id, gameName: g.name })} className="overflow-hidden rounded-xl border border-border text-left">
                  <img src={g.box_art_url.replace("{width}", "188").replace("{height}", "250")} alt="" loading="lazy" className="aspect-[3/4] w-full object-cover" />
                  <div className="truncate p-1 text-xs">{g.name}</div>
                </button>
              ))}
            </div>
          ) : !details ? <div className="text-muted-foreground">Loading channel…</div> : (
            <ChannelPanel tab={panel} d={details} onVod={(id) => { playerRef.current?.playVod(id); setPanel(null); say("Playing past broadcast."); }} onTwitch={openTwitch} />
          )}
        </div>
      )}

      {/* Gaze zones + cursor */}
      {trackOn && !paused && hud.zone && <div className={`gaze-zone gaze-zone-${hud.zone}`} style={{ opacity: 0.3 + hud.progress * 0.7 }}><span>{hud.zone.toUpperCase()}</span></div>}
      {trackOn && !paused && hud.src && (
        <div className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2" style={{ left: `${hud.x * 100}%`, top: `${hud.y * 100}%` }}>
          <svg width="56" height="56" viewBox="0 0 56 56" className={hud.src === "hand" ? "text-accent" : "text-primary"}>
            <circle cx="28" cy="28" r="6" fill="currentColor" opacity="0.8" />
            <circle cx="28" cy="28" r="22" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
            <circle cx="28" cy="28" r="22" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray={`${hud.progress * 138} 138`} transform="rotate(-90 28 28)" />
          </svg>
        </div>
      )}
      {calibStep !== null && (
        <div className="fixed inset-0 z-[60] bg-background/90">
          <div className="absolute left-1/2 top-1/3 -translate-x-1/2 text-center font-display tracking-widest text-muted-foreground">LOOK AT THE DOT · {calibStep + 1}/5</div>
          <div className="calib-dot" style={{ left: `${CAL[calibStep]![0] * 100}%`, top: `${CAL[calibStep]![1] * 100}%` }} />
        </div>
      )}
    </main>
  );
}

function RailBtn({ label, icon, onClick }: { label: string; icon: string; onClick: () => void }) {
  return (
    <button data-gaze onClick={onClick} className="flex flex-col items-center gap-0.5 text-xl drop-shadow transition hover:text-primary">
      <span className="glass grid h-11 w-11 place-items-center rounded-full">{icon}</span>
      <span className="text-[10px] font-semibold">{label}</span>
    </button>
  );
}


function ChannelPanel({ tab, d, onVod, onTwitch }: { tab: Panel; d: Details; onVod: (id: string) => void; onTwitch: () => void }) {
  if (!d.user) return <div className="text-muted-foreground">Channel unavailable.</div>;
  const u = d.user;
  if (tab === "vods") return d.videos.length ? (
    <div className="grid grid-cols-2 gap-3">{d.videos.map((v) => (
      <button key={v.id} data-gaze onClick={() => onVod(v.id)} className="overflow-hidden rounded-xl border border-border text-left hover:border-primary">
        <img src={v.thumbnail_url.replace("%{width}", "320").replace("%{height}", "180")} alt="" className="aspect-video w-full object-cover bg-muted" />
        <div className="p-2 text-xs"><div className="line-clamp-2">{v.title}</div><div className="text-muted-foreground">{v.duration} · {new Date(v.created_at).toLocaleDateString()}</div></div>
      </button>))}</div>) : <div className="text-muted-foreground">No past broadcasts are available for this channel.</div>;
  if (tab === "clips") return d.clips.length ? (
    <div className="grid grid-cols-2 gap-3">{d.clips.map((c) => (
      <a key={c.id} data-gaze href={c.url} target="_blank" rel="noopener" className="overflow-hidden rounded-xl border border-border hover:border-primary">
        <img src={c.thumbnail_url} alt="" className="aspect-video w-full object-cover" />
        <div className="p-2 text-xs"><div className="line-clamp-2">{c.title}</div><div className="text-muted-foreground">{fmt(c.view_count)} views</div></div>
      </a>))}</div>) : <div className="text-muted-foreground">No clips yet.</div>;
  if (tab === "links") return (
    <div className="space-y-2">
      <a data-gaze href={`https://twitch.tv/${u.login}`} target="_blank" rel="noopener" className="btn-hud-primary block text-center">twitch.tv/{u.login}</a>
      <a data-gaze href={`https://twitch.tv/${u.login}/about`} target="_blank" rel="noopener" className="btn-hud block text-center">About page (panels & socials)</a>
      {d.links.map((l) => <a key={l} data-gaze href={l} target="_blank" rel="noopener" className="btn-hud block truncate">{l}</a>)}
      {!d.links.length && <p className="text-sm text-muted-foreground">No links in this streamer's bio. Twitch doesn't share panel links through its API, so open the About page to see them.</p>}
    </div>);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <img src={u.profile_image_url} alt="" className="h-20 w-20 rounded-full ring-2 ring-primary" />
        <div><div className="font-display text-2xl font-bold">{u.display_name}</div>
          <div className="text-sm text-muted-foreground">{d.followers !== null ? `${fmt(d.followers)} followers · ` : ""}{u.broadcaster_type || "streamer"} · since {new Date(u.created_at).getFullYear()}</div></div>
      </div>
      <p className="text-sm">{u.description || "No bio."}</p>
      {d.channel && <div className="flex flex-wrap gap-2">{[d.channel.game_name, ...(d.channel.tags ?? [])].filter(Boolean).map((t) => <span key={t} className="rounded-full border border-border px-2 py-0.5 text-xs">{t}</span>)}</div>}
      {d.schedule.length > 0 && <div><div className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">Upcoming</div>
        {d.schedule.map((s) => <div key={s.id} className="text-sm">{new Date(s.start_time).toLocaleString()} — {s.title || s.category?.name}</div>)}</div>}
      <button data-gaze onClick={onTwitch} className="btn-hud-primary w-full">Open channel on Twitch (follow there)</button>
    </div>);
}

function Settings(p: { eyesOn: boolean; setEyesOn: (v: boolean) => void; handsOn: boolean; setHandsOn: (v: boolean) => void; dwell: number; setDwell: (v: number) => void; zone: number; setZone: (v: number) => void; pinchSens: number; setPinchSens: (v: number) => void; blinkConfirm: boolean; setBlinkConfirm: (v: boolean) => void; onCalibrate: () => void }) {
  const Row = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="flex items-center justify-between gap-4 py-2 text-sm"><span>{label}</span>{children}</label>;
  return (
    <div className="divide-y divide-border">
      <Row label="Eye tracking"><input type="checkbox" checked={p.eyesOn} onChange={(e) => p.setEyesOn(e.target.checked)} /></Row>
      <Row label="Hand tracking"><input type="checkbox" checked={p.handsOn} onChange={(e) => p.setHandsOn(e.target.checked)} /></Row>
      <Row label="Long blink confirms"><input type="checkbox" checked={p.blinkConfirm} onChange={(e) => p.setBlinkConfirm(e.target.checked)} /></Row>
      <Row label={`Gaze hold time ${p.dwell}ms`}><input type="range" min={500} max={3000} step={100} value={p.dwell} onChange={(e) => p.setDwell(+e.target.value)} /></Row>
      <Row label={`Edge zone size ${Math.round(p.zone * 100)}%`}><input type="range" min={0.05} max={0.25} step={0.01} value={p.zone} onChange={(e) => p.setZone(+e.target.value)} /></Row>
      <Row label={`Pinch sensitivity ${p.pinchSens.toFixed(2)}`}><input type="range" min={0.2} max={0.6} step={0.05} value={p.pinchSens} onChange={(e) => p.setPinchSens(+e.target.value)} /></Row>
      <div className="pt-4"><button data-gaze onClick={p.onCalibrate} className="btn-hud-primary w-full">Calibrate eyes</button></div>
      <div className="pt-4 text-xs leading-relaxed text-muted-foreground">
        <b className="text-foreground">Eyes:</b> look at the bottom/top edge to change stream, right edge for info, hold gaze on any button to press it.<br />
        <b className="text-foreground">Hands:</b> point = cursor · pinch = click · swipe up/down = next/prev · swipe right/left = open/close info · fist = channel · ✌ = past streams · open palm (hold) = pause.<br />
        <b className="text-foreground">Keys:</b> ↑↓ · i · v · space · m · esc
      </div>
    </div>);
}
