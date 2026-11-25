import { useEffect, useRef, useState } from "react";

interface ChatMsg {
  id: string;
  user: string;
  color: string;
  text: string;
}

export function TwitchChat({ channel, onClose }: { channel: string; onClose: () => void }) {
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [status, setStatus] = useState<"connecting" | "connected" | "closed">("connecting");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMsgs([]);
    setStatus("connecting");
    const ws = new WebSocket("wss://irc-ws.chat.twitch.tv:443");

    ws.onopen = () => {
      ws.send("CAP REQ :twitch.tv/tags");
      ws.send(`NICK justinfan${Math.floor(10000 + Math.random() * 89999)}`);
      ws.send(`JOIN #${channel.toLowerCase()}`);
      setStatus("connected");
    };

    ws.onmessage = (ev) => {
      const raw = String(ev.data);
      for (const line of raw.split("\r\n")) {
        if (line.startsWith("PING")) {
          ws.send(line.replace("PING", "PONG"));
          continue;
        }
        const m = line.match(/^@([^ ]+) :([^!]+)!.* PRIVMSG #[^ ]+ :(.+)$/);
        if (!m) continue;
        const tags = Object.fromEntries((m[1] ?? "").split(";").map((kv) => kv.split("=")));
        const user = tags["display-name"] || m[2] || "viewer";
        const color = tags["color"] || "hsl(var(--primary))";
        const text = m[3] ?? "";
        const id = tags["id"] || `${Date.now()}-${Math.random()}`;
        setMsgs((prev) => [...prev.slice(-60), { id, user, color, text }]);
      }
    };

    ws.onclose = () => setStatus("closed");
    ws.onerror = () => setStatus("closed");
    return () => ws.close();
  }, [channel]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs.length]);

  return (
    <div className="glass fixed inset-x-0 bottom-0 z-30 flex h-[50dvh] flex-col rounded-t-3xl p-4 animate-slide-up md:inset-x-auto md:left-1/2 md:w-[32rem] md:-translate-x-1/2">
      <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-muted-foreground/40" />
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-sm font-bold uppercase tracking-widest text-primary">Live Chat · @{channel}</h2>
          <span className={`h-2 w-2 rounded-full ${status === "connected" ? "bg-primary" : "bg-muted-foreground"}`} />
        </div>
        <button data-gaze onClick={onClose} className="btn-hud">✕</button>
      </div>
      <div className="flex-1 space-y-1.5 overflow-y-auto pr-1 text-sm">
        {msgs.length === 0 && (
          <div className="py-8 text-center text-xs text-muted-foreground">
            {status === "connecting" ? "Connecting to Twitch chat…" : "Waiting for chat messages…"}
          </div>
        )}
        {msgs.map((m) => (
          <div key={m.id} className="break-words leading-snug">
            <span className="font-semibold" style={{ color: m.color }}>{m.user}</span>
            <span className="text-muted-foreground">: </span>
            <span>{m.text}</span>
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
}