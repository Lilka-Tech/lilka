import type { CSSProperties } from 'react';
import { useEffect, useRef } from 'react';
import { useConversationReadability, useReducedDecorativeMotion } from '@/client/lilka/contexts/ConversationReadabilityContext';
import type { AppearanceBackgroundActivity, AppearanceBackgroundDefinition } from '@/server/shared/schemas/appearance-schemas';
import { useBackground } from './BackgroundContext';

export const BACKGROUND_RENDERERS = {
  none: 'css',
  dots: 'css',
  grid: 'css',
  lines: 'css',
  noise: 'css',
  'gradient-flow': 'css',
  aurora: 'css',
  particles: 'canvas2d',
  orb: 'canvas2d',
} as const;

const layerStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  overflow: 'hidden',
  pointerEvents: 'none',
  userSelect: 'none',
  zIndex: 0,
};

export function BackgroundCanvas({ definition, activity }: { definition?: AppearanceBackgroundDefinition; activity?: AppearanceBackgroundActivity } = {}) {
  const context = useBackground();
  const { preference } = useConversationReadability();
  const reducedMotion = useReducedDecorativeMotion();
  const resolved = definition ?? context.background.definition;
  const resolvedActivity = activity ?? context.activity;
  if (resolved.effect === 'none' || preference.motion === 'off') return null;
  if (BACKGROUND_RENDERERS[resolved.effect] === 'css') return <CssBackground definition={resolved} reducedMotion={reducedMotion} />;
  return <CanvasBackground definition={resolved} activity={resolvedActivity} reducedMotion={reducedMotion} />;
}

function CssBackground({ definition, reducedMotion }: { definition: AppearanceBackgroundDefinition; reducedMotion: boolean }) {
  const color = definition.colors[0] ?? 'var(--lk-accent)';
  const alphaColor = `color-mix(in oklab, ${color} ${Math.round(definition.opacity * 100)}%, transparent)`;
  const size = `${definition.scale}px ${definition.scale}px`;
  let backgroundImage: string | undefined;
  let backgroundSize: string | undefined = size;
  let animation: string | undefined;

  if (definition.effect === 'dots') backgroundImage = `radial-gradient(circle at 1px 1px, ${alphaColor} 1px, transparent 1.5px)`;
  if (definition.effect === 'grid')
    backgroundImage = `linear-gradient(${alphaColor} 1px, transparent 1px), linear-gradient(90deg, ${alphaColor} 1px, transparent 1px)`;
  if (definition.effect === 'lines') backgroundImage = `linear-gradient(${alphaColor} 1px, transparent 1px)`;
  if (definition.effect === 'noise') {
    backgroundImage = `repeating-radial-gradient(circle at 20% 30%, ${alphaColor} 0 0.7px, transparent 0.8px 4px)`;
    backgroundSize = `${Math.max(12, definition.scale)}px ${Math.max(12, definition.scale)}px`;
  }
  if (definition.effect === 'gradient-flow' || definition.effect === 'aurora') {
    const [a, b = a, c = 'var(--lk-bg)'] = definition.colors;
    backgroundImage =
      definition.effect === 'aurora'
        ? `radial-gradient(ellipse at 20% 15%, color-mix(in oklab, ${a} ${definition.opacity * 100}%, transparent), transparent 58%), radial-gradient(ellipse at 78% 75%, color-mix(in oklab, ${b} ${definition.opacity * 100}%, transparent), transparent 62%), radial-gradient(ellipse at 55% 5%, color-mix(in oklab, ${c} ${definition.opacity * 70}%, transparent), transparent 50%)`
        : `linear-gradient(120deg, color-mix(in oklab, ${a} ${definition.opacity * 100}%, transparent), color-mix(in oklab, ${b} ${definition.opacity * 100}%, transparent), color-mix(in oklab, ${c} ${definition.opacity * 75}%, transparent))`;
    backgroundSize = '180% 180%';
    animation = `lk-background-drift ${Math.max(8, 32 / Math.max(0.1, definition.speed))}s ease-in-out infinite alternate`;
  }

  return (
    <div
      aria-hidden="true"
      data-background-effect={definition.effect}
      style={{ ...layerStyle, backgroundImage, backgroundSize, animation: reducedMotion ? 'none' : animation }}
    >
      <style>{`@keyframes lk-background-drift { from { background-position: 0% 20%; transform: scale(1); } to { background-position: 100% 80%; transform: scale(1.04); } }`}</style>
    </div>
  );
}

function CanvasBackground({
  definition,
  activity,
  reducedMotion,
}: {
  definition: AppearanceBackgroundDefinition;
  activity: AppearanceBackgroundActivity;
  reducedMotion: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    const context = canvas?.getContext('2d');
    if (!canvas || !parent || !context) return;
    let frame = 0;
    let width = 1;
    let height = 1;
    let last = 0;
    let hidden = document.hidden;
    const particles = Array.from({ length: Math.round(18 + definition.intensity * 34) }, (_, index) => ({
      x: ((index * 47) % 101) / 100,
      y: ((index * 71) % 97) / 96,
      phase: index * 0.73,
      radius: 0.8 + (index % 4) * 0.45,
    }));

    const resize = () => {
      const rect = parent.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const resolveColor = (value: string) => {
      const match = value.match(/^var\((--[^)]+)\)$/);
      return match ? getComputedStyle(document.documentElement).getPropertyValue(match[1]).trim() || '#8f46c7' : value;
    };
    const colors = definition.colors.map(resolveColor);
    const draw = (time: number) => {
      context.clearRect(0, 0, width, height);
      if (definition.effect === 'particles') drawParticles(context, width, height, time, definition, colors, particles);
      else drawOrb(context, width, height, time, definition, colors, activity);
    };
    const loop = (time: number) => {
      frame = 0;
      if (time - last >= 1000 / 30) {
        draw(time);
        last = time;
      }
      start();
    };
    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    const start = () => {
      if (!frame && !hidden && !reducedMotion) frame = requestAnimationFrame(loop);
    };
    const onVisibility = () => {
      hidden = document.hidden;
      if (hidden) stop();
      else start();
    };
    const observer = new ResizeObserver(() => {
      resize();
      if (reducedMotion) draw(0);
    });
    resize();
    observer.observe(parent);
    document.addEventListener('visibilitychange', onVisibility);
    if (reducedMotion) draw(0);
    else start();
    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [activity, definition, reducedMotion]);

  return <canvas ref={canvasRef} data-background-effect={definition.effect} style={{ ...layerStyle, width: '100%', height: '100%' }} />;
}

function drawParticles(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
  definition: AppearanceBackgroundDefinition,
  colors: string[],
  particles: Array<{ x: number; y: number; phase: number; radius: number }>,
) {
  const seconds = time / 1000;
  context.globalAlpha = definition.opacity;
  for (let index = 0; index < particles.length; index++) {
    const particle = particles[index];
    const x = ((particle.x + seconds * definition.speed * 0.006 * (1 + (index % 3))) % 1) * width;
    const y = (particle.y + Math.sin(seconds * definition.speed + particle.phase) * 0.025) * height;
    context.beginPath();
    context.fillStyle = colors[index % colors.length] ?? '#8f46c7';
    context.arc(x, y, particle.radius * (0.7 + definition.intensity), 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;
}

const ACTIVITY_ENERGY: Record<AppearanceBackgroundActivity, number> = {
  idle: 0.15,
  pending: 0.42,
  thinking: 0.55,
  responding: 0.72,
  'tool-running': 1,
  'tool-error': 1,
  compacting: 0.88,
  'compaction-error': 1,
  'awaiting-user': 0.62,
  completed: 0.82,
  error: 0.9,
  cancelled: 0.25,
};

function drawOrb(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
  definition: AppearanceBackgroundDefinition,
  colors: string[],
  activity: AppearanceBackgroundActivity,
) {
  const seconds = time / 1000;
  const energy = ACTIVITY_ENERGY[activity];
  const isError = activity === 'error' || activity === 'tool-error' || activity === 'compaction-error';
  const isTool = activity === 'tool-running' || activity === 'tool-error';
  const isCompacting = activity === 'compacting' || activity === 'compaction-error';
  const isThinking = activity === 'thinking';
  const pulseWave = isTool
    ? Math.sin(seconds * 5.5) * 0.65 + Math.sin(seconds * 11) * 0.35
    : isCompacting
      ? Math.sin(seconds * 2.8)
      : isThinking
        ? Math.sin(seconds * 1.35)
        : Math.sin(seconds * (0.7 + definition.speed * 2 + energy * 2));
  const pulse = 1 + pulseWave * (0.025 + energy * (isThinking ? 0.035 : 0.055));
  const radius = Math.min(width, height) * (0.11 + definition.scale / 900) * pulse;
  const orbit = isCompacting ? seconds * 1.4 : seconds * definition.speed * 0.35;
  const x = width * 0.72 + Math.sin(orbit) * width * (isCompacting ? 0.055 : 0.025);
  const y = height * 0.34 + Math.cos(isCompacting ? orbit : seconds * definition.speed * 0.28) * height * (isCompacting ? 0.045 : 0.02);
  const gradient = context.createRadialGradient(x - radius * 0.25, y - radius * 0.3, radius * 0.08, x, y, radius * 1.35);
  const primary = isError ? '#ef4444' : isCompacting ? '#22d3ee' : isTool ? '#f59e0b' : (colors[0] ?? '#8f46c7');
  const secondary = isError ? '#fb7185' : isCompacting ? '#818cf8' : isTool ? '#facc15' : (colors[1] ?? primary);
  gradient.addColorStop(0, secondary);
  gradient.addColorStop(0.48, primary);
  gradient.addColorStop(1, 'transparent');
  context.save();
  context.globalAlpha = Math.min(0.8, definition.opacity * (0.72 + energy * 0.35));
  context.fillStyle = gradient;
  context.beginPath();
  const points = 72;
  for (let point = 0; point <= points; point++) {
    const angle = (point / points) * Math.PI * 2;
    const lobes = isTool ? 6 : isCompacting ? 2 : isThinking ? 4 : 3;
    const direction = isCompacting ? -1 : 1;
    const wobble = 1 + Math.sin(angle * lobes + seconds * definition.speed * 2.4 * direction) * (0.025 + definition.intensity * energy * 0.075);
    const px = x + Math.cos(angle) * radius * wobble;
    const py = y + Math.sin(angle) * radius * wobble;
    if (point === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  }
  context.closePath();
  context.fill();
  context.restore();
}
