import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

interface TwitchPlayerApi {
  setChannel(c: string): void; setVideo(v: string, t?: number): void; play(): void; pause(): void;
  isPaused(): boolean; setMuted(m: boolean): void; getMuted(): boolean; setVolume(v: number): void;
}
declare global { interface Window { Twitch?: { Player: new (el: HTMLElement, o: object) => TwitchPlayerApi } } }

export interface PlayerHandle { togglePause(): void; toggleMute(): boolean; playVod(id: string): void; setVolume(v: number): void }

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

export const TwitchPlayer = forwardRef<PlayerHandle, { channel: string | null }>(({ channel }, ref) => {
  const el = useRef<HTMLDivElement>(null);
  const p = useRef<TwitchPlayerApi | null>(null);
  const first = useRef<string | null>(null);

  useEffect(() => {
    if (!channel) return;
    if (p.current) { p.current.setChannel(channel); return; }
    if (first.current) return;
    first.current = channel;
    void loadScript().then(() => {
      if (!el.current || !window.Twitch) return;
      p.current = new window.Twitch.Player(el.current, {
        channel, parent: parents(), width: "100%", height: "100%", muted: true, autoplay: true,
      });
    });
  }, [channel]);

  useImperativeHandle(ref, () => ({
    togglePause: () => { const x = p.current; if (!x) return; if (x.isPaused()) x.play(); else x.pause(); },
    toggleMute: () => { const x = p.current; if (!x) return true; const m = !x.getMuted(); x.setMuted(m); return m; },
    playVod: (id) => p.current?.setVideo(`v${id}`, 0),
    setVolume: (v) => { p.current?.setMuted(false); p.current?.setVolume(v); },
  }));

  return <div ref={el} className="absolute left-1/2 top-0 h-full aspect-video -translate-x-1/2 [&_iframe]:h-full [&_iframe]:w-full" />;
});
TwitchPlayer.displayName = "TwitchPlayer";
