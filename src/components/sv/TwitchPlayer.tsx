import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

interface TwitchPlayerApi {
  setChannel(c: string): void; setVideo(v: string, t?: number): void; play(): void; pause(): void;
  isPaused(): boolean; setMuted(m: boolean): void; getMuted(): boolean; setVolume(v: number): void;
  addEventListener(event: string, cb: () => void): void;
}
interface TwitchPlayerCtor {
  new (el: HTMLElement, o: object): TwitchPlayerApi;
  READY: string; PLAYING: string; PAUSE: string; ENDED: string; OFFLINE: string;
}
declare global { interface Window { Twitch?: { Player: TwitchPlayerCtor } } }

export interface PlayerHandle {
  play(): void; pause(): void; togglePause(): void; toggleMute(): boolean; playVod(id: string): void; setVolume(v: number): void;
}

// Twitch requires every ancestor frame's domain in "parent", or it refuses to connect.
const parents = () => {
  const s = new Set([window.location.hostname, "lovable.dev", "lovable.app", "localhost"]);
  const ao = (window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins;
  if (ao) for (let i = 0; i < ao.length; i++) { try { s.add(new URL(ao[i]!).hostname); } catch { /* skip */ } }
  try { if (document.referrer) s.add(new URL(document.referrer).hostname); } catch { /* skip */ }
  return [...s];
};

let scriptP: Promise<void> | null = null;
const loadScript = () =>
  (scriptP ??= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://player.twitch.tv/js/embed/v1.js"; s.onload = () => res(); s.onerror = rej;
    document.head.appendChild(s);
  }));

export const TwitchPlayer = forwardRef<PlayerHandle, { channel: string | null; focusX?: number; onPlayingChange?: (playing: boolean) => void }>(({ channel, focusX = 0.5, onPlayingChange }, ref) => {
  const el = useRef<HTMLDivElement>(null);
  const p = useRef<TwitchPlayerApi | null>(null);
  const first = useRef<string | null>(null);
  const playingRef = useRef(false);
  const onPlayCb = useRef(onPlayingChange);
  onPlayCb.current = onPlayingChange;

  const setPlaying = (v: boolean) => {
    playingRef.current = v;
    onPlayCb.current?.(v);
  };

  useEffect(() => {
    if (!channel) return;
    setPlaying(false);
    if (p.current) { p.current.setChannel(channel); return; }
    if (first.current) return;
    first.current = channel;
    void loadScript().then(() => {
      if (!el.current || !window.Twitch) return;
      const P = window.Twitch.Player;
      const player = new P(el.current, {
        channel, parent: parents(), width: "100%", height: "100%", muted: true, autoplay: true,
      });
      player.addEventListener(P.PLAYING, () => setPlaying(true));
      player.addEventListener(P.PAUSE, () => setPlaying(false));
      player.addEventListener(P.ENDED, () => setPlaying(false));
      player.addEventListener(P.OFFLINE, () => setPlaying(false));
      p.current = player;
    });
  }, [channel]);

  useImperativeHandle(ref, () => ({
    play: () => { p.current?.play(); },
    pause: () => { p.current?.pause(); setPlaying(false); },
    togglePause: () => {
      const x = p.current; if (!x) return;
      if (playingRef.current && !x.isPaused()) { x.pause(); setPlaying(false); }
      else x.play();
    },
    toggleMute: () => { const x = p.current; if (!x) return true; const m = !x.getMuted(); x.setMuted(m); return m; },
    playVod: (id) => { setPlaying(false); p.current?.setVideo(`v${id}`, 0); },
    setVolume: (v) => { p.current?.setMuted(false); p.current?.setVolume(v); },
  }));

  const pct = Math.max(0, Math.min(1, focusX)) * 100;
  return (
    <div
      ref={el}
      style={{ left: `${pct}%`, transform: `translateX(-${pct}%)` }}
      className="absolute top-0 h-full aspect-video transition-all duration-500 ease-out [&_iframe]:h-full [&_iframe]:w-full"
    />
  );
});
TwitchPlayer.displayName = "TwitchPlayer";
