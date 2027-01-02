import { useEffect, useRef, useState } from 'react';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import styles from './DrawingOverlayApp.module.css';
import { HandoffOverlayLayer } from './HandoffOverlayLayer';

interface PencilStroke {
  points: [number, number][];
  finishedAtMs: number | null;
}

const PENCIL_COLOR: [number, number, number] = [255, 69, 58];
const PENCIL_WIDTH = 4;
/** Completed strokes stay visible briefly, then fade out cleanly (Hex ink feel). */
const STROKE_HOLD_MS = 450;
const STROKE_FADE_MS = 550;

function computeStrokeAlpha(finishedAtMs: number | null, nowMs: number): number {
  if (finishedAtMs === null) return 1;
  const age = nowMs - finishedAtMs;
  if (age <= STROKE_HOLD_MS) return 1;
  const fadeProgress = (age - STROKE_HOLD_MS) / STROKE_FADE_MS;
  return Math.max(0, 1 - fadeProgress);
}

function traceStrokePath(ctx: CanvasRenderingContext2D, points: readonly [number, number][], width: number, height: number): void {
  const first = points[0];
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(first[0] * width, first[1] * height);
  for (const pt of points.slice(1)) ctx.lineTo(pt[0] * width, pt[1] * height);
  ctx.stroke();
}

function drawPencilStroke(ctx: CanvasRenderingContext2D, stroke: PencilStroke, width: number, height: number, alpha: number): void {
  if (stroke.points.length < 2 || alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = PENCIL_WIDTH + 3;
  traceStrokePath(ctx, stroke.points, width, height);
  ctx.strokeStyle = `rgba(${PENCIL_COLOR[0]}, ${PENCIL_COLOR[1]}, ${PENCIL_COLOR[2]}, 0.96)`;
  ctx.lineWidth = PENCIL_WIDTH;
  traceStrokePath(ctx, stroke.points, width, height);
  ctx.restore();
}

function syncCanvasSize(canvas: HTMLCanvasElement, dpr: number, w: number, h: number): void {
  const scaledW = Math.round(w * dpr);
  const scaledH = Math.round(h * dpr);
  if (canvas.width !== scaledW) canvas.width = scaledW;
  if (canvas.height !== scaledH) canvas.height = scaledH;
}

function pruneAndDrawStrokes(ctx: CanvasRenderingContext2D, strokes: PencilStroke[], w: number, h: number, nowMs: number): PencilStroke[] {
  const alive: PencilStroke[] = [];
  for (const stroke of strokes) {
    const alpha = computeStrokeAlpha(stroke.finishedAtMs, nowMs);
    if (alpha <= 0.01) continue;
    drawPencilStroke(ctx, stroke, w, h, alpha);
    alive.push(stroke);
  }
  return alive;
}

function paintCanvas(canvas: HTMLCanvasElement, strokesRef: React.RefObject<PencilStroke[]>, active: PencilStroke | null, nowMs: number): void {
  const dpr = Math.max(1, window.devicePixelRatio);
  const w = window.innerWidth;
  const h = window.innerHeight;
  syncCanvasSize(canvas, dpr, w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  strokesRef.current = pruneAndDrawStrokes(ctx, strokesRef.current, w, h, nowMs);
  if (active) drawPencilStroke(ctx, active, w, h, 1);
}

export function DrawingOverlayApp() {
  const api = getElectronAPI()?.ambient;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<PencilStroke[]>([]);
  const activeStrokeRef = useRef<PencilStroke | null>(null);
  const strokeStartMsRef = useRef<number>(0);
  const [interactive, setInteractive] = useState(false);

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    const offCfg = api?.onOverlayConfig((cfg) => setInteractive(cfg.interactive));
    const offClear = api?.onOverlayClear(() => {
      strokesRef.current = [];
      activeStrokeRef.current = null;
    });

    let rafId = 0;
    const tick = (now: number) => {
      if (canvasRef.current) paintCanvas(canvasRef.current, strokesRef, activeStrokeRef.current, now);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      offCfg?.();
      offClear?.();
    };
  }, [api]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return;
    const x = e.clientX / Math.max(1, window.innerWidth);
    const y = e.clientY / Math.max(1, window.innerHeight);
    strokeStartMsRef.current = Date.now();
    activeStrokeRef.current = { points: [[x, y]], finishedAtMs: null };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeStrokeRef.current) return;
    activeStrokeRef.current.points.push([e.clientX / Math.max(1, window.innerWidth), e.clientY / Math.max(1, window.innerHeight)]);
  };

  const finishStroke = () => {
    const stroke = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (!stroke) return;
    if (stroke.points.length <= 2) {
      const pt = stroke.points[0];
      if (pt) api?.sendOverlayClick({ x: pt[0], y: pt[1], button: 0 });
      return;
    }
    // Fade stroke smoothly on screen while immediately triggering keyframe capture in Electron Main.
    strokesRef.current.push({ points: stroke.points, finishedAtMs: performance.now() });
    api?.sendOverlayStroke({
      durationMs: Math.max(50, Date.now() - strokeStartMsRef.current),
      tool: 'pen',
      color: PENCIL_COLOR,
      width: PENCIL_WIDTH,
      fw: Math.max(1, Math.round(window.innerWidth)),
      fh: Math.max(1, Math.round(window.innerHeight)),
      points: stroke.points,
    });
  };

  return (
    <div className={`${styles.overlay} ${interactive ? styles.interactive : styles.passive}`}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
      />
      <HandoffOverlayLayer />
    </div>
  );
}
