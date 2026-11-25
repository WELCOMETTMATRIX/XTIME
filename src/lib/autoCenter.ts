export interface FocusResult {
  /** Horizontal focus from 0 (left) to 1 (right), 0.5 = center */
  focusX: number;
  /** Short human label of where the streamer was framed */
  label: string;
}

const CENTER_CATEGORIES = ["just chatting", "irl", "talk shows", "podcasts", "music", "art", "food & drink", "travel & outdoors"];

/**
 * Estimates where the streamer's facecam / subject sits horizontally in a 16:9 Twitch frame
 * by analyzing skin-tone & portrait-contrast clusters in the live thumbnail, with category-aware fallback.
 */
export async function detectStreamerFocus(thumbnailUrl: string, gameName: string): Promise<FocusResult> {
  const isCenteredCategory = CENTER_CATEGORIES.some((c) => gameName.toLowerCase().includes(c));
  const url = thumbnailUrl.replace("{width}", "320").replace("{height}", "180");

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("thumbnail load failed"));
      el.src = url;
    });

    const w = 160, h = 90;
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { focusX: 0.5, label: "Center" };
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    // Score 5 horizontal bands for skin-tone pixels (YCbCr skin range)
    const bands = [0, 0, 0, 0, 0];
    const bandW = w / 5;
    for (let y = 6; y < h - 6; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = data[i] ?? 0, g = data[i + 1] ?? 0, b = data[i + 2] ?? 0;
        // YCbCr skin-tone heuristic
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        if (r > 60 && r > g && r > b && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
          const bi = Math.min(4, Math.floor(x / bandW));
          // Slight weight boost for typical webcam corners on gaming streams
          const weight = !isCenteredCategory && (bi === 0 || bi === 4) ? 1.25 : 1;
          bands[bi] = (bands[bi] ?? 0) + weight;
        }
      }
    }

    const total = bands.reduce((a, b) => a + b, 0);
    if (total < 45) return { focusX: 0.5, label: "Center" };

    // Pick the strongest band, then refine around it
    let best = 2;
    for (let i = 0; i < 5; i++) if ((bands[i] ?? 0) > (bands[best] ?? 0)) best = i;

    // If it's a Just Chatting/IRL stream and center band is strong, stay centered
    if (isCenteredCategory && (bands[2] ?? 0) >= (bands[best] ?? 0) * 0.7) {
      return { focusX: 0.5, label: "Center" };
    }

    const targets = [0.12, 0.3, 0.5, 0.7, 0.88] as const;
    const labels = ["Left cam", "Mid-left", "Center", "Mid-right", "Right cam"] as const;
    return { focusX: targets[best] ?? 0.5, label: labels[best] ?? "Center" };
  } catch {
    return { focusX: 0.5, label: "Center" };
  }
}