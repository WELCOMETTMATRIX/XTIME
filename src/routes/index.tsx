import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getStreams, getTopGames, findGame, getChannelDetails, createClip, type Stream, type Game } from "@/lib/twitch.functions";
import { Tracker, mapGaze, type Calib, type Frame, type Gesture } from "@/lib/tracking";
import { parseCommand } from "@/lib/commands";
import { TwitchPlayer, type PlayerHandle } from "@/components/sv/TwitchPlayer";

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
interface MyClip { id: string; url: string; editUrl: string; channel: string; title: string; at: number }
type Details = Awaited<ReturnType<typeof getChannelDetails>>;
interface Filters { gameId?: string | undefined; gameName?: string | undefined; language?: string | undefined; maxViewers?: number | undefined }
const DEFAULT_CALIB: Calib = { minX: 0.3, maxX: 0.7, minY: 0.35, maxY: 0.65 };
const fmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : `${n}`);

function StreamVision() {
  const fetchStreams = useServerFn(getStreams);
  const fetchGames = useServerFn(getTopGames);
  const fetchGame = useServerFn(findGame);
  const fetchDetails = useServerFn(getChannelDetails);
  const doClip = useServerFn(createClip);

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
  const [aiOpen, setAiOpen] = useState(false);
  const [interim, setInterim] = useState("");
  const [alwaysOn, setAlwaysOn] = useState(false);
  const [volume, setVolume] = useState(0.6);
  const [clipBusy, setClipBusy] = useState(false);
  const [myClips, setMyClips] = useState<MyClip[]>([]);
  useEffect(() => { try { setMyClips(JSON.parse(localStorage.getItem("anx-clips") ?? "[]") as MyClip[]); } catch { /* empty */ } }, []);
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

  const applyFilters = useCallback((f: Filters) => { seen.current.clear(); setFilters(f); setPanel(null); void load(f, false); }, [load]);
  const next = useCallback(() => { setDir("up"); setIdx((i) => Math.min(i + 1, Math.max(streams.length - 1, 0))); }, [streams.length]);
  const prev = useCallback(() => { setDir("down"); setIdx((i) => Math.max(i - 1, 0)); }, []);
  const openTwitch = useCallback(() => { if (current) window.open(`https://twitch.tv/${current.user_login}`, "_blank", "noopener"); }, [current]);
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);
  useEffect(() => {
    const pick = () => { const v = window.speechSynthesis?.getVoices() ?? []; voiceRef.current = v.find((x) => /Samantha|Siri|Natural|Google US English|Aria|Jenny/i.test(x.name) && x.lang.startsWith("en")) ?? v.find((x) => x.lang.startsWith("en")) ?? null; };
    pick(); window.speechSynthesis?.addEventListener?.("voiceschanged", pick);
    return () => window.speechSynthesis?.removeEventListener?.("voiceschanged", pick);
  }, []);
  const speaking = useRef(false);
  const say = (text: string) => {
    setLog((l) => [...l.slice(-8), { who: "jarvis", text }]);
    try {
      const u = new SpeechSynthesisUtterance(text); u.rate = 1.04; u.pitch = 1.05; if (voiceRef.current) u.voice = voiceRef.current;
      u.onstart = () => { speaking.current = true; }; u.onend = () => { speaking.current = false; };
      window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
    } catch { /* no voice */ }
  };
  const pickOne = (...o: string[]) => o[Math.floor(Math.random() * o.length)]!;

  const makeClip = useCallback(async () => {
    if (!current) return say("There's no live stream to clip.");
    if (clipBusy) return;
    setClipBusy(true); say(pickOne("Clipping the last thirty seconds.", "Got it — making a clip now.", "Capturing that moment."));
    try {
      const r = await doClip({ data: { broadcasterId: current.user_id } });
      if (!r.ok) { say(r.error); return; }
      const c: MyClip = { id: r.id, url: r.url, editUrl: r.editUrl, channel: current.user_name, title: current.title, at: Date.now() };
      setMyClips((m) => { const n = [c, ...m].slice(0, 50); localStorage.setItem("anx-clips", JSON.stringify(n)); return n; });
      setPanel("clips"); say(`Clip saved from ${current.user_name}. It'll be ready in a few seconds.`);
    } catch { say("Twitch didn't respond. Try clipping again."); }
    finally { setClipBusy(false); }
  }, [current, clipBusy, doClip]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = useCallback(async (text: string, fromAlways = false) => {
    const c = parseCommand(text);
    if (fromAlways && c.type === "unknown") return; // ignore background chatter
    setLog((l) => [...l.slice(-8), { who: "you", text }]);
    const name = current?.user_name ?? "this stream";
    switch (c.type) {
      case "next": next(); return say(pickOne("Next up.", "Swiping forward.", "Here's another one."));
      case "prev": prev(); return say(pickOne("Going back.", "Previous stream."));
      case "random": setDir("up"); setIdx(Math.floor(Math.random() * Math.max(streams.length, 1))); return say("Surprise pick.");
      case "feed": applyFilters({}); return say("Back to the top live streams.");
      case "channel": setPanel("channel"); return say(`Here's ${name}'s profile.`);
      case "vods": setPanel("vods"); return say(`Past broadcasts from ${name}.`);
      case "clips": setPanel("clips"); return say("Here are the clips.");
      case "links": setPanel("links"); return say(`${name}'s links.`);
      case "close": setPanel(null); setAiOpen(false); return say("Closed.");
      case "settings": setPanel("settings"); return say("Opening settings.");
      case "discover": setPanel("discover"); return say("Pick a category.");
      case "openTwitch": openTwitch(); return say(`Opening ${name} on Twitch.`);
      case "pause": playerRef.current?.togglePause(); return say(playing ? "Paused." : "Playing.");
      case "mute": { const m = playerRef.current?.toggleMute() ?? true; setMuted(m); return say(m ? "Muted." : "Sound on."); }
      case "volume": { const v = Math.max(0, Math.min(1, volume + (c.dir === "up" ? 0.2 : -0.2))); setVolume(v); playerRef.current?.setVolume(v); setMuted(false); return say(`Volume ${Math.round(v * 100)} percent.`); }
      case "clip": return void makeClip();
      case "whatsOn": return say(current ? `${current.user_name}, playing ${current.game_name} for ${fmt(current.viewer_count)} viewers. ${current.title}` : "Nothing is loaded yet.");
      case "help": return say("Say next, previous, pause, mute, volume up, make a clip, show past streams, open links, or find any game, like find Valorant.");
      case "language": applyFilters({ ...filters, language: c.code, maxViewers: undefined }); return say(`Streams in ${c.code.toUpperCase()}.`);
      case "maxViewers": applyFilters({ ...filters, maxViewers: c.value }); return say(`Smaller streams, under ${fmt(c.value)} viewers.`);
      case "followed": return say("Followed channels need a personal Twitch sign-in, which isn't set up yet.");
      case "game": {
        if (!c.query) { applyFilters({}); return say("Showing top live streams."); }
        const g = await fetchGame({ data: { query: c.query } });
        if (!g) return say(`I couldn't find ${c.query} on Twitch.`);
        applyFilters({ gameId: g.id, gameName: g.name }); return say(pickOne(`Live ${g.name}, coming up.`, `Here's ${g.name} live.`));
      }
      default: return say(pickOne("Sorry, I didn't get that. Say help to hear what I can do.", "Hmm, try saying next, make a clip, or find Minecraft."));
    }
  }, [next, prev, applyFilters, openTwitch, filters, fetchGame, current, playing, volume, makeClip, streams.length]); // eslint-disable-line react-hooks/exhaustive-deps

  type SRe = { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>; resultIndex: number };
  type SR = { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; onresult: (e: SRe) => void; onend: () => void; onerror: (e: { error: string }) => void };
  const recRef = useRef<SR | null>(null);
  const alwaysRef = useRef(false); alwaysRef.current = alwaysOn;
  const runRef = useRef(run); runRef.current = run;
  const listen = useCallback((always = false) => {
    const W = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) { setAiOpen(true); return say("Voice isn't supported in this browser. Type your command instead."); }
    recRef.current?.stop();
    const r = new Ctor(); r.lang = "en-US"; r.continuous = always; r.interimResults = true;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]; const t = res?.[0]?.transcript ?? "";
        if (speaking.current) continue;
        if (res?.isFinal) { setInterim(""); if (t.trim()) void runRef.current(t, always); } else setInterim(t);
      }
    };
    r.onerror = (e) => { if (e.error === "not-allowed") { setAlwaysOn(false); say("I need microphone access to listen."); } };
    r.onend = () => { setInterim(""); if (alwaysRef.current && recRef.current === r) { try { r.start(); } catch { /* restart later */ } } else setListening(false); };
    recRef.current = r; setListening(true);
    try { r.start(); } catch { setListening(false); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (alwaysOn) listen(true); else if (recRef.current) { const r = recRef.current; recRef.current = null; r.stop(); setListening(false); } }, [alwaysOn, listen]);

  const makeClipRef = useRef(makeClip); makeClipRef.current = makeClip;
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
      else if (e.key === "c") void makeClipRef.current();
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

  const panelTitle = panel === "vods" ? "Past streams" : panel === "channel" ? "Channel" : panel ? panel[0]!.toUpperCase() + panel.slice(1) : "";
  const swipeDown = (e: React.PointerEvent) => { swipeRef.current = { x: e.clientX, y: e.clientY, t: Date.now() }; };

  return (
    <main className="relative flex h-[100dvh] w-screen items-stretch justify-center overflow-hidden bg-background font-body text-foreground wide:gap-4 wide:p-4">
      <div className="pointer-events-none absolute inset-0 bg-[image:var(--gradient-ambient)]" />
      {current?.thumbnail_url && (
        <img key={current.id} src={current.thumbnail_url.replace("{width}", "640").replace("{height}", "360")} alt="" className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-30 blur-3xl" />
      )}

      {/* Vertical 9:16 stage — full screen on phones, centered card on tablets / laptops / landscape */}
      <section className="relative z-10 h-full w-full shrink-0 overflow-hidden bg-card wide:aspect-[9/16] wide:w-auto wide:max-w-[min(100%,calc(100vw-30rem))] wide:rounded-[2.25rem] wide:border wide:border-border wide:shadow-[var(--shadow-glow)]">
        <TwitchPlayer ref={playerRef} channel={current?.user_login ?? null} onPlayingChange={setPlaying} />
        <div
          className={`absolute inset-0 z-[5] touch-none ${playing ? "" : "pointer-events-none"}`}
          onPointerDown={swipeDown}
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
          <div className="absolute inset-0 z-[6] grid place-items-center p-6 text-center text-sm text-muted-foreground">
            {loading ? <div className="flex flex-col items-center gap-3"><div className="ai-bubble ai-bubble-listening relative" />Finding live streams…</div> : error ? <span className="text-destructive">{error}</span> : "No live streams match this filter."}
          </div>
        )}
        {!playing && current && (
          <button onClick={() => playerRef.current?.play()} className="glass-pill absolute left-1/2 top-1/2 z-[7] -translate-x-1/2 translate-y-16 px-5 py-2.5 text-sm font-semibold">▶ Tap to play</button>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[6] h-64 bg-gradient-to-t from-background/90 via-background/40 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 top-0 z-[6] h-28 bg-gradient-to-b from-background/70 to-transparent" />

        <header className="absolute inset-x-0 top-0 z-20 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <button data-gaze onClick={() => setPanel("discover")} className="glass-pill min-w-0 justify-self-start truncate px-3.5 py-1.5 text-xs font-semibold">
            {filterLabel} <span className="text-muted-foreground">· {streams.length ? idx + 1 : 0}/{streams.length}</span>
          </button>
          {trackOn ? (
            <div className="flex shrink-0 gap-1.5">
              <button data-gaze onClick={() => setPausedTrack((p) => !p)} className="glass-pill px-3 py-1.5 text-xs">{paused ? "▶ Track" : "❚❚ Track"}</button>
              <button data-gaze onClick={stopTracking} className="glass-pill px-3 py-1.5 text-xs">Cam ✕</button>
            </div>
          ) : <button onClick={startTracking} className="glass-pill-primary shrink-0 px-3.5 py-1.5 text-xs font-semibold">👁 ✋ Enable</button>}
        </header>

        {current && (
          <div key={current.id} onPointerDown={swipeDown}
            onPointerUp={(e) => { const s = swipeRef.current; swipeRef.current = null; if (!s) return; const dy = e.clientY - s.y; if (Math.abs(dy) >= 40) { if (dy < 0) next(); else prev(); } }}
            className={`absolute bottom-0 left-0 right-16 z-10 touch-none p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] wide:right-0 ${dir === "up" ? "animate-slide-up" : "animate-slide-down"}`}>
            <button data-gaze onClick={() => setPanel("channel")} className="flex min-w-0 items-center gap-2.5">
              {current.profile_image_url && <img src={current.profile_image_url} alt="" className="h-9 w-9 shrink-0 rounded-full ring-2 ring-foreground/70" />}
              <span className="truncate font-display text-lg font-bold">{current.user_name}</span>
            </button>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="rounded-md bg-live px-1.5 py-0.5 font-bold text-live-foreground">LIVE</span>
              <span className="glass-pill px-2 py-0.5">{fmt(current.viewer_count)} watching</span>
              <span className="glass-pill max-w-[12rem] truncate px-2 py-0.5">{current.game_name}</span>
            </div>
            <p className="mt-2 line-clamp-2 text-sm text-foreground/90">{current.title}</p>
          </div>
        )}

        {/* swipe hint arrows on wide screens */}
        <div className="absolute right-3 top-1/2 z-20 hidden -translate-y-1/2 flex-col gap-2 wide:flex">
          <button data-gaze aria-label="Previous stream" onClick={prev} className="glass-pill grid h-10 w-10 place-items-center">▲</button>
          <button data-gaze aria-label="Next stream" onClick={next} className="glass-pill grid h-10 w-10 place-items-center">▼</button>
        </div>
      </section>

      {/* Action rail — over the video on phones, beside it on wider screens */}
      <nav className="absolute bottom-24 right-2 z-20 flex flex-col items-center gap-2.5 wide:static wide:z-10 wide:justify-end wide:pb-6">
        <RailBtn label={playing ? "Pause" : "Play"} icon={playing ? "❚❚" : "▶"} onClick={() => playerRef.current?.togglePause()} />
        <RailBtn label={clipBusy ? "Clipping" : "Clip"} icon="✂" active={clipBusy} onClick={() => void makeClip()} />
        <RailBtn label="Info" icon="ⓘ" active={panel === "channel"} onClick={() => setPanel(panel === "channel" ? null : "channel")} />
        <RailBtn label="Past" icon="⏪" active={panel === "vods"} onClick={() => setPanel(panel === "vods" ? null : "vods")} />
        <RailBtn label="Clips" icon="🎞" active={panel === "clips"} onClick={() => setPanel(panel === "clips" ? null : "clips")} />
        <RailBtn label="Links" icon="🔗" active={panel === "links"} onClick={() => setPanel(panel === "links" ? null : "links")} />
        <RailBtn label={muted ? "Muted" : "Sound"} icon={muted ? "🔇" : "🔊"} onClick={() => setMuted(playerRef.current?.toggleMute() ?? true)} />
        <RailBtn label="Setup" icon="⚙" active={panel === "settings"} onClick={() => setPanel(panel === "settings" ? null : "settings")} />
      </nav>

      {/* Panels: bottom sheet on phones, docked side column on tablets / laptops / landscape */}
      {panel && (
        <aside className="glass-sheet fixed inset-x-0 bottom-0 z-30 flex max-h-[78dvh] flex-col rounded-t-[2rem] animate-slide-up wide:relative wide:inset-auto wide:z-10 wide:h-full wide:max-h-none wide:w-[min(26rem,38vw)] wide:shrink-0 wide:rounded-[2rem] wide:animate-slide-side">
          <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-foreground/25 wide:hidden" />
          <div className="flex shrink-0 items-center justify-between gap-2 px-5 pb-2 pt-3">
            <h2 className="truncate font-display text-xl font-bold">{panelTitle}</h2>
            <button data-gaze aria-label="Close" onClick={() => setPanel(null)} className="glass-pill grid h-8 w-8 shrink-0 place-items-center text-sm">✕</button>
          </div>
          {panel !== "settings" && panel !== "discover" && (
            <div className="mx-5 mb-3 grid shrink-0 grid-cols-4 gap-1 rounded-full bg-foreground/10 p-1 text-xs font-semibold">
              {(["channel", "vods", "clips", "links"] as const).map((p) => <button key={p} data-gaze onClick={() => setPanel(p)} className={`rounded-full py-1.5 transition ${panel === p ? "bg-foreground/90 text-background shadow" : "text-foreground/80"}`}>{p === "vods" ? "Past" : p === "channel" ? "Info" : p[0]!.toUpperCase() + p.slice(1)}</button>)}
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            {panel === "settings" ? (
              <Settings {...{ eyesOn, setEyesOn, handsOn, setHandsOn, dwell, setDwell, zone, setZone, pinchSens, setPinchSens, blinkConfirm, setBlinkConfirm, alwaysOn, setAlwaysOn }} onCalibrate={() => { if (!trackOn) return say("Enable the camera first."); setPanel(null); setCalibStep(0); }} />
            ) : panel === "discover" ? (
              <div className="grid grid-cols-3 gap-2">
                <button data-gaze onClick={() => applyFilters({})} className="glass-pill-primary col-span-3 py-2.5 text-sm font-semibold">All top live streams</button>
                {games.map((g) => (
                  <button key={g.id} data-gaze onClick={() => applyFilters({ ...filters, gameId: g.id, gameName: g.name })} className="overflow-hidden rounded-2xl bg-foreground/5 text-left ring-1 ring-border transition hover:ring-primary">
                    <img src={g.box_art_url.replace("{width}", "188").replace("{height}", "250")} alt="" loading="lazy" className="aspect-[3/4] w-full object-cover" />
                    <div className="truncate p-1.5 text-xs">{g.name}</div>
                  </button>
                ))}
              </div>
            ) : panel === "clips" ? (
              <div className="space-y-4">
                <button data-gaze disabled={clipBusy || !current} onClick={() => void makeClip()} className="glass-pill-primary w-full py-2.5 text-sm font-semibold disabled:opacity-50">{clipBusy ? "Making clip…" : `✂ Clip the last 30s of ${current?.user_name ?? "this stream"}`}</button>
                {myClips.length > 0 && (
                  <div><div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Made here</div>
                    <div className="space-y-2">{myClips.map((c) => (
                      <div key={c.id} className="flex items-center gap-2 rounded-2xl bg-foreground/5 p-2.5 ring-1 ring-border">
                        <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{c.channel}</div><div className="truncate text-xs text-muted-foreground">{new Date(c.at).toLocaleString()} · {c.title}</div></div>
                        <a data-gaze href={c.url} target="_blank" rel="noopener" className="glass-pill shrink-0 px-3 py-1 text-xs">Watch</a>
                        <a data-gaze href={c.editUrl} target="_blank" rel="noopener" className="glass-pill shrink-0 px-3 py-1 text-xs">Edit</a>
                      </div>))}</div></div>
                )}
                <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Top clips</div>
                {!details ? <div className="text-muted-foreground">Loading…</div> : <ChannelPanel tab="clips" d={details} onVod={() => {}} onTwitch={openTwitch} />}
              </div>
            ) : !details ? <div className="text-muted-foreground">Loading channel…</div> : (
              <ChannelPanel tab={panel} d={details} onVod={(id) => { playerRef.current?.playVod(id); setPanel(null); say("Playing past broadcast."); }} onTwitch={openTwitch} />
            )}
          </div>
        </aside>
      )}

      {/* Camera PiP */}
      <div className={`glass-sheet fixed left-3 top-16 z-30 w-28 overflow-hidden rounded-2xl wide:left-6 wide:top-6 wide:w-48 ${trackOn ? "" : "hidden"}`}>
        <video ref={camRef} muted playsInline className="aspect-video w-full -scale-x-100 object-cover" />
        <div className="flex justify-between px-2 py-1 font-mono text-[9px] text-muted-foreground">
          <span className={hud.face ? "text-primary" : "text-destructive"}>👁{hud.face ? "OK" : "—"}</span>
          <span className={hud.hands ? "text-primary" : ""}>✋{hud.hands}</span>
          <span className="uppercase text-primary">{hud.gesture}</span>
        </div>
      </div>
      {trackErr && <div className="glass-sheet fixed inset-x-3 top-16 z-30 rounded-2xl p-3 text-sm text-destructive">{trackErr}</div>}

      {/* ANOMALYXIS — Siri-style bubble */}
      {(aiOpen || interim || listening) && (
        <div className="glass-sheet fixed bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.5rem)] left-1/2 z-40 w-[min(24rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-[1.75rem] p-4 animate-slide-up wide:left-auto wide:right-6 wide:translate-x-0">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-display text-xs font-bold tracking-[0.3em] text-primary">ANOMALYXIS</span>
            <button onClick={() => { setAiOpen(false); recRef.current?.stop(); }} className="text-xs text-muted-foreground">Hide</button>
          </div>
          <div className="max-h-48 space-y-1.5 overflow-y-auto text-sm">
            {log.slice(-4).map((m, i) => <div key={i} className={m.who === "jarvis" ? "text-foreground" : "ml-auto w-fit max-w-[85%] rounded-2xl bg-primary/20 px-3 py-1 text-right"}>{m.text}</div>)}
            {interim && <div className="ml-auto w-fit max-w-[85%] rounded-2xl bg-foreground/10 px-3 py-1 text-right italic text-muted-foreground">{interim}…</div>}
          </div>
          {listening && <div className="mt-3 flex h-6 items-end justify-center gap-1">{[0, 1, 2, 3, 4, 5, 6].map((i) => <span key={i} className="voice-bar" style={{ animationDelay: `${i * 0.09}s` }} />)}</div>}
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (cmd.trim()) void run(cmd); setCmd(""); }}>
            <input value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="Type a command…" className="min-w-0 flex-1 rounded-full bg-foreground/10 px-4 py-2 text-sm outline-none ring-1 ring-border focus:ring-primary" />
            <button type="button" onClick={() => setAlwaysOn((a) => !a)} className={`shrink-0 rounded-full px-3 text-xs font-semibold ring-1 ring-border ${alwaysOn ? "bg-primary text-primary-foreground" : ""}`}>{alwaysOn ? "Always on" : "Hands-free"}</button>
          </form>
        </div>
      )}
      <button
        data-gaze
        aria-label="Talk to Anomalyxis"
        onClick={() => { setAiOpen(true); if (listening && !alwaysOn) recRef.current?.stop(); else if (!alwaysOn) listen(false); }}
        onContextMenu={(e) => { e.preventDefault(); setAiOpen((o) => !o); }}
        className={`ai-bubble fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-40 -translate-x-1/2 wide:left-auto wide:right-6 wide:translate-x-0 ${listening ? "ai-bubble-listening" : ""}`}
      >
        <span className="sr-only">Anomalyxis</span>
      </button>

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
        <div className="fixed inset-0 z-[60] bg-background/90 backdrop-blur-xl">
          <div className="absolute left-1/2 top-1/3 -translate-x-1/2 text-center text-sm text-muted-foreground">Look at the dot · {calibStep + 1}/5</div>
          <div className="calib-dot" style={{ left: `${CAL[calibStep]![0] * 100}%`, top: `${CAL[calibStep]![1] * 100}%` }} />
        </div>
      )}
    </main>
  );
}

function RailBtn({ label, icon, onClick, active }: { label: string; icon: string; onClick: () => void; active?: boolean }) {
  return (
    <button data-gaze onClick={onClick} className="group flex flex-col items-center gap-1 text-lg">
      <span className={`grid h-11 w-11 place-items-center rounded-full transition group-hover:scale-105 group-active:scale-95 ${active ? "glass-pill-primary" : "glass-pill"}`}>{icon}</span>
      <span className="text-[10px] font-semibold drop-shadow">{label}</span>
    </button>
  );
}


function ChannelPanel({ tab, d, onVod, onTwitch }: { tab: Panel; d: Details; onVod: (id: string) => void; onTwitch: () => void }) {
  if (!d.user) return <div className="text-muted-foreground">Channel unavailable.</div>;
  const u = d.user;
  if (tab === "vods") return d.videos.length ? (
    <div className="grid grid-cols-2 gap-3">{d.videos.map((v) => (
      <button key={v.id} data-gaze onClick={() => onVod(v.id)} className="overflow-hidden rounded-2xl bg-foreground/5 ring-1 ring-border text-left hover:border-primary">
        <img src={v.thumbnail_url.replace("%{width}", "320").replace("%{height}", "180")} alt="" className="aspect-video w-full object-cover bg-muted" />
        <div className="p-2 text-xs"><div className="line-clamp-2">{v.title}</div><div className="text-muted-foreground">{v.duration} · {new Date(v.created_at).toLocaleDateString()}</div></div>
      </button>))}</div>) : <div className="text-muted-foreground">No past broadcasts are available for this channel.</div>;
  if (tab === "clips") return d.clips.length ? (
    <div className="grid grid-cols-2 gap-3">{d.clips.map((c) => (
      <a key={c.id} data-gaze href={c.url} target="_blank" rel="noopener" className="overflow-hidden rounded-2xl bg-foreground/5 ring-1 ring-border hover:border-primary">
        <img src={c.thumbnail_url} alt="" className="aspect-video w-full object-cover" />
        <div className="p-2 text-xs"><div className="line-clamp-2">{c.title}</div><div className="text-muted-foreground">{fmt(c.view_count)} views</div></div>
      </a>))}</div>) : <div className="text-muted-foreground">No clips yet.</div>;
  if (tab === "links") return (
    <div className="space-y-2">
      <a data-gaze href={`https://twitch.tv/${u.login}`} target="_blank" rel="noopener" className="glass-pill-primary px-4 py-2.5 text-sm font-semibold block text-center">twitch.tv/{u.login}</a>
      <a data-gaze href={`https://twitch.tv/${u.login}/about`} target="_blank" rel="noopener" className="glass-pill block px-4 py-2.5 text-sm text-center">About page (panels & socials)</a>
      {d.links.map((l) => <a key={l} data-gaze href={l} target="_blank" rel="noopener" className="glass-pill block px-4 py-2.5 text-sm truncate">{l}</a>)}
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
      <button data-gaze onClick={onTwitch} className="glass-pill-primary px-4 py-2.5 text-sm font-semibold w-full">Open channel on Twitch (follow there)</button>
    </div>);
}

function Settings(p: { eyesOn: boolean; setEyesOn: (v: boolean) => void; handsOn: boolean; setHandsOn: (v: boolean) => void; dwell: number; setDwell: (v: number) => void; zone: number; setZone: (v: number) => void; pinchSens: number; setPinchSens: (v: number) => void; blinkConfirm: boolean; setBlinkConfirm: (v: boolean) => void; alwaysOn: boolean; setAlwaysOn: (v: boolean) => void; onCalibrate: () => void }) {
  const Row = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="flex items-center justify-between gap-4 py-2 text-sm"><span>{label}</span>{children}</label>;
  return (
    <div className="divide-y divide-border">
      <Row label="Hands-free voice (always listening)"><input type="checkbox" checked={p.alwaysOn} onChange={(e) => p.setAlwaysOn(e.target.checked)} /></Row>
      <Row label="Eye tracking"><input type="checkbox" checked={p.eyesOn} onChange={(e) => p.setEyesOn(e.target.checked)} /></Row>
      <Row label="Hand tracking"><input type="checkbox" checked={p.handsOn} onChange={(e) => p.setHandsOn(e.target.checked)} /></Row>
      <Row label="Long blink confirms"><input type="checkbox" checked={p.blinkConfirm} onChange={(e) => p.setBlinkConfirm(e.target.checked)} /></Row>
      <Row label={`Gaze hold time ${p.dwell}ms`}><input type="range" min={500} max={3000} step={100} value={p.dwell} onChange={(e) => p.setDwell(+e.target.value)} /></Row>
      <Row label={`Edge zone size ${Math.round(p.zone * 100)}%`}><input type="range" min={0.05} max={0.25} step={0.01} value={p.zone} onChange={(e) => p.setZone(+e.target.value)} /></Row>
      <Row label={`Pinch sensitivity ${p.pinchSens.toFixed(2)}`}><input type="range" min={0.2} max={0.6} step={0.05} value={p.pinchSens} onChange={(e) => p.setPinchSens(+e.target.value)} /></Row>
      <div className="pt-4"><button data-gaze onClick={p.onCalibrate} className="glass-pill-primary px-4 py-2.5 text-sm font-semibold w-full">Calibrate eyes</button></div>
      <div className="pt-4 text-xs leading-relaxed text-muted-foreground">
        <b className="text-foreground">Eyes:</b> look at the bottom/top edge to change stream, right edge for info, hold gaze on any button to press it.<br />
        <b className="text-foreground">Hands:</b> point = cursor · pinch = click · swipe up/down = next/prev · swipe right/left = open/close info · fist = channel · ✌ = past streams · open palm (hold) = pause.<br />
        <b className="text-foreground">Voice:</b> tap the bubble and say “next”, “make a clip”, “volume up”, “find Valorant”, “help”.<br /><b className="text-foreground">Keys:</b> ↑↓ · i · v · c (clip) · space · m · esc
      </div>
    </div>);
}
