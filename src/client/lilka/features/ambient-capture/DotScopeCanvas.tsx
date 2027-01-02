import { useEffect, useRef } from 'react';

interface DotScopeCanvasProps {
  rms: number;
  mode?: 'live' | 'processing';
  width?: number;
  height?: number;
}

const COLS = 27;
const ROWS = 7;
const HARMONICS: ReadonlyArray<{ speed: number; weight: number; spatial: number }> = [
  { speed: 0.85, weight: 0.52, spatial: 1.4 },
  { speed: 1.3, weight: 0.4, spatial: 2.4 },
  { speed: 1.9, weight: 0.28, spatial: 3.8 },
  { speed: 2.65, weight: 0.2, spatial: 5.5 },
];

interface ScopeRuntime {
  level: number;
  presence: number;
  time: number;
  phasesA: number[];
  phasesB: number[];
  phosphor: Float32Array;
}

function createRuntime(): ScopeRuntime {
  return {
    level: 0,
    presence: 0,
    time: 0,
    phasesA: [0.1, 1.7, 3.3, 4.6],
    phasesB: [2.4, 0.6, 5.1, 1.9],
    phosphor: new Float32Array(COLS * ROWS),
  };
}

function sampleTraceY(normX: number, amp: number, phases: readonly number[], dir: number): number {
  let wave = 0;
  for (let k = 0; k < HARMONICS.length; k += 1) {
    const h = HARMONICS[k] as { speed: number; weight: number; spatial: number };
    const ph = phases[k] as number;
    wave += Math.sin(normX * h.spatial * Math.PI * dir + ph) * h.weight;
  }
  return wave * amp * Math.sin(normX * Math.PI);
}

function stepEnvelope(current: number, target: number, riseTau: number, fallTau: number, dt: number): number {
  const tau = target > current ? riseTau : fallTau;
  return current + (target - current) * (1 - Math.exp(-dt / tau));
}

function stepPhases(rt: ScopeRuntime, dt: number): void {
  const speedScale = 0.55 + rt.level * 1.45;
  for (let k = 0; k < HARMONICS.length; k += 1) {
    const sp = (HARMONICS[k] as { speed: number }).speed;
    rt.phasesA[k] = ((rt.phasesA[k] as number) + dt * sp * 2.2 * speedScale) % (Math.PI * 2);
    rt.phasesB[k] = ((rt.phasesB[k] as number) + dt * sp * 1.9 * speedScale) % (Math.PI * 2);
  }
}

function resolveTargets(rms: number, mode: 'live' | 'processing'): { level: number; presence: number } {
  if (mode === 'processing') return { level: 0.22, presence: 0.85 };
  return {
    level: Math.min(1, Math.max(0, (rms - 0.004) * 7.5)),
    presence: rms > 0.005 ? 1 : 0,
  };
}

function advanceRuntime(rt: ScopeRuntime, rms: number, mode: 'live' | 'processing', dt: number): void {
  rt.time += dt;
  const targets = resolveTargets(rms, mode);
  rt.level = stepEnvelope(rt.level, targets.level, 0.045, 0.14, dt);
  rt.presence = stepEnvelope(rt.presence, targets.presence, 0.12, 0.42, dt);
  stepPhases(rt, dt);
}

function computeProcessingEnergy(rt: ScopeRuntime, normX: number, yNorm: number, edge: number): number {
  const sweepPos = ((rt.time * 0.85) % 1.4) - 0.2;
  const dBeam = Math.abs(normX - sweepPos);
  const beam = Math.exp(-(dBeam * dBeam) / 0.025);
  const yA = sampleTraceY(normX, 0.36, rt.phasesA, 1);
  const dist = Math.abs(yNorm - yA);
  return Math.min(1, (0.14 + 0.86 * beam) * Math.exp(-(dist * dist) / 0.16) * edge);
}

function computeLiveEnergy(rt: ScopeRuntime, normX: number, yNorm: number, edge: number): number {
  const amp = (0.2 + rt.level * 0.92) * Math.max(0.35, rt.presence);
  const dA = Math.abs(yNorm - sampleTraceY(normX, amp, rt.phasesA, 1));
  const dB = Math.abs(yNorm - sampleTraceY(normX, amp * 0.85, rt.phasesB, -1));
  const spread = 0.095 + rt.level * 0.08;
  const glow = (Math.exp(-(dA * dA) / spread) + Math.exp(-(dB * dB) / spread) * 0.82) * edge * (0.42 + 0.58 * rt.presence);
  const centerline = Math.exp(-(yNorm * yNorm) / 0.09) * 0.42 * edge;
  return Math.min(1, Math.max(centerline, glow));
}

function computeDotEnergy(rt: ScopeRuntime, col: number, row: number, mode: 'live' | 'processing'): number {
  const midRow = (ROWS - 1) / 2;
  const normX = col / (COLS - 1);
  const edge = Math.sin(normX * Math.PI) ** 0.72;
  const yNorm = (row - midRow) / midRow;
  return mode === 'processing' ? computeProcessingEnergy(rt, normX, yNorm, edge) : computeLiveEnergy(rt, normX, yNorm, edge);
}

function renderDotCell(ctx: CanvasRenderingContext2D, rt: ScopeRuntime, idx: number, target: number, decay: number, cx: number, cy: number): void {
  const prev = rt.phosphor[idx] as number;
  const energy = target > prev ? target : prev * decay + target * (1 - decay);
  rt.phosphor[idx] = energy;
  if (energy < 0.03) return;
  const radius = 0.82 + energy * 0.62;
  const alpha = Math.min(1, 0.22 + energy * 0.78);
  ctx.fillStyle = `rgba(248, 246, 240, ${alpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawDotLattice(ctx: CanvasRenderingContext2D, rt: ScopeRuntime, width: number, height: number, mode: 'live' | 'processing', dt: number): void {
  ctx.clearRect(0, 0, width, height);
  const stepX = (width - 6) / (COLS - 1);
  const stepY = (height - 5) / (ROWS - 1);
  const decay = Math.exp(-dt / 0.08);

  for (let row = 0; row < ROWS; row += 1) {
    for (let col = 0; col < COLS; col += 1) {
      const target = computeDotEnergy(rt, col, row, mode);
      renderDotCell(ctx, rt, row * COLS + col, target, decay, 3 + col * stepX, 2.5 + row * stepY);
    }
  }
}

export function DotScopeCanvas({ rms, mode = 'live', width = 94, height = 22 }: DotScopeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rmsRef = useRef(rms);
  const modeRef = useRef(mode);
  rmsRef.current = rms;
  modeRef.current = mode;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const rt = createRuntime();
    let lastTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;
      advanceRuntime(rt, rmsRef.current, modeRef.current, dt);
      drawDotLattice(ctx, rt, width, height, modeRef.current, dt);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [width, height]);

  return <canvas ref={canvasRef} style={{ width: `${width}px`, height: `${height}px`, display: 'block', flexShrink: 0 }} />;
}
