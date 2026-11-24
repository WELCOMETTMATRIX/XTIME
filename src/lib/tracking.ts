// Local webcam tracking: MediaPipe Face (iris) + Hand landmarkers, all on-device.
import type { FaceLandmarker, HandLandmarker, NormalizedLandmark } from "@mediapipe/tasks-vision";

export type Gesture = "none" | "pinch" | "palm" | "point" | "fist" | "victory";
export interface HandState { gesture: Gesture; x: number; y: number; landmarks: NormalizedLandmark[]; handedness: string }
export interface Frame {
  face: boolean; gazeRaw: { x: number; y: number } | null; blinkClosed: boolean;
  hands: HandState[]; swipe: "up" | "down" | "left" | "right" | null; fps: number;
}

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const FACE = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const HAND = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const d = (a: NormalizedLandmark, b: NormalizedLandmark) => Math.hypot(a.x - b.x, a.y - b.y);

export function classify(lm: NormalizedLandmark[], pinchSens: number): Gesture {
  const w = lm[0]!; const palm = d(w, lm[9]!);
  const ext = (tip: number, pip: number) => d(lm[tip]!, w) > d(lm[pip]!, w) * 1.15;
  const idx = ext(8, 6), mid = ext(12, 10), ring = ext(16, 14), pinky = ext(20, 18);
  if (d(lm[4]!, lm[8]!) < palm * pinchSens) return "pinch";
  if (idx && mid && ring && pinky) return "palm";
  if (idx && mid && !ring && !pinky) return "victory";
  if (idx && !mid && !ring && !pinky) return "point";
  if (!idx && !mid && !ring && !pinky) return "fist";
  return "none";
}

export class Tracker {
  video: HTMLVideoElement; face?: FaceLandmarker; hand?: HandLandmarker;
  running = false; eyes = true; hands = true; pinchSens = 0.35;
  private trail: { t: number; x: number; y: number }[] = [];
  private lastSwipe = 0; private last = performance.now(); private fps = 0;
  onFrame: (f: Frame) => void = () => {};
  constructor(video: HTMLVideoElement) { this.video = video; }

  async start() {
    const { FilesetResolver, FaceLandmarker, HandLandmarker } = await import("@mediapipe/tasks-vision");
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" } });
    this.video.srcObject = stream; await this.video.play();
    const fs = await FilesetResolver.forVisionTasks(WASM);
    [this.face, this.hand] = await Promise.all([
      FaceLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: FACE, delegate: "GPU" }, runningMode: "VIDEO", numFaces: 1, outputFaceBlendshapes: true }),
      HandLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: HAND, delegate: "GPU" }, runningMode: "VIDEO", numHands: 2 }),
    ]);
    this.running = true; this.loop();
  }
  stop() {
    this.running = false;
    (this.video.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    this.video.srcObject = null; this.face?.close(); this.hand?.close();
  }
  private loop = () => {
    if (!this.running) return;
    const now = performance.now();
    if (this.video.readyState >= 2) this.process(now);
    requestAnimationFrame(this.loop);
  };
  private process(now: number) {
    const dt = now - this.last; this.last = now; this.fps = this.fps * 0.9 + (1000 / Math.max(dt, 1)) * 0.1;
    const f: Frame = { face: false, gazeRaw: null, blinkClosed: false, hands: [], swipe: null, fps: this.fps };
    if (this.eyes && this.face) {
      const r = this.face.detectForVideo(this.video, now);
      const lm = r.faceLandmarks[0];
      if (lm && lm.length > 473) {
        f.face = true;
        // iris center relative to eye corners (horizontal) + lids (vertical), blended with head pose
        const eye = (iris: number, outer: number, inner: number, top: number, bot: number) => ({
          x: (lm[iris]!.x - lm[outer]!.x) / (lm[inner]!.x - lm[outer]!.x),
          y: (lm[iris]!.y - lm[top]!.y) / Math.max(lm[bot]!.y - lm[top]!.y, 1e-4),
        });
        const L = eye(468, 33, 133, 159, 145), R = eye(473, 263, 362, 386, 374);
        const nose = lm[1]!, l = lm[234]!, rr = lm[454]!, top = lm[10]!, chin = lm[152]!;
        const yaw = (nose.x - l.x) / (rr.x - l.x), pitch = (nose.y - top.y) / (chin.y - top.y);
        f.gazeRaw = { x: 1 - ((L.x + (1 - R.x)) / 2 * 0.5 + yaw * 0.5), y: ((L.y + R.y) / 2) * 0.4 + pitch * 0.6 };
        const bs = r.faceBlendshapes[0]?.categories ?? [];
        const g = (n: string) => bs.find((c) => c.categoryName === n)?.score ?? 0;
        f.blinkClosed = g("eyeBlinkLeft") > 0.55 && g("eyeBlinkRight") > 0.55;
      }
    }
    if (this.hands && this.hand) {
      const r = this.hand.detectForVideo(this.video, now);
      r.landmarks.forEach((lm, i) => {
        f.hands.push({ gesture: classify(lm, this.pinchSens), x: 1 - lm[8]!.x, y: lm[8]!.y, landmarks: lm, handedness: r.handedness[i]?.[0]?.categoryName ?? "" });
      });
      const h = r.landmarks[0];
      if (h) {
        this.trail.push({ t: now, x: 1 - h[0]!.x, y: h[0]!.y });
        this.trail = this.trail.filter((p) => now - p.t < 300);
        const a = this.trail[0]!, b = this.trail[this.trail.length - 1]!;
        const dx = b.x - a.x, dy = b.y - a.y;
        if (now - this.lastSwipe > 800 && Math.max(Math.abs(dx), Math.abs(dy)) > 0.25) {
          f.swipe = Math.abs(dy) > Math.abs(dx) ? (dy < 0 ? "up" : "down") : dx < 0 ? "left" : "right";
          this.lastSwipe = now; this.trail = [];
        }
      } else this.trail = [];
    }
    this.onFrame(f);
  }
}

export interface Calib { minX: number; maxX: number; minY: number; maxY: number }
export const mapGaze = (raw: { x: number; y: number }, c: Calib) => ({
  x: Math.min(1, Math.max(0, (raw.x - c.minX) / (c.maxX - c.minX || 1))),
  y: Math.min(1, Math.max(0, (raw.y - c.minY) / (c.maxY - c.minY || 1))),
});
