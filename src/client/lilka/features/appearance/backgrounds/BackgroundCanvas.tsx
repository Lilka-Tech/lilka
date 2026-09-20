import type { CSSProperties } from 'react';
import { useEffect, useRef } from 'react';
import { useConversationReadability, useReducedDecorativeMotion } from '@/client/lilka/contexts/ConversationReadabilityContext';
import type { AppearanceBackgroundActivity, AppearanceBackgroundDefinition } from '@/server/shared/schemas/appearance-schemas';
import { useBackground } from './BackgroundContext';
import { isReactBitsBackgroundEffect, ReactBitsBackground } from './ReactBitsBackground';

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
  'rb-aurora': 'react-bits',
  'rb-soft-aurora': 'react-bits',
  'rb-particles': 'react-bits',
  'rb-plasma': 'react-bits',
  'rb-grainient': 'react-bits',
  'rb-light-rays': 'react-bits',
  'rb-waves': 'react-bits',
  'rb-threads': 'react-bits',
  'rb-ripple-grid': 'react-bits',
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
  if (isReactBitsBackgroundEffect(resolved.effect)) {
    return <ReactBitsBackground definition={resolved} reducedMotion={reducedMotion} />;
  }
  if (BACKGROUND_RENDERERS[resolved.effect] === 'css') return <CssBackground definition={resolved} reducedMotion={reducedMotion} />;
  return <CanvasBackground definition={resolved} activity={resolvedActivity} reducedMotion={reducedMotion} />;
}

function CssBackground({ definition, reducedMotion }: { definition: AppearanceBackgroundDefinition; reducedMotion: boolean }) {
  const color = definition.colors[0] ?? 'var(--lk-accent)';
  const alphaColor = `color-mix(in oklab, ${color} ${Math.round(definition.opacity * 100)}%, transparent)`;
  const size = `${definition.scale}px ${definition.scale}px`;
  let backgroundImage: string | undefined;
  let backgroundSize: string | undefined = size;

  if (definition.effect === 'dots') backgroundImage = `radial-gradient(circle at 1px 1px, ${alphaColor} 1px, transparent 1.5px)`;
  if (definition.effect === 'grid')
    backgroundImage = `linear-gradient(${alphaColor} 1px, transparent 1px), linear-gradient(90deg, ${alphaColor} 1px, transparent 1px)`;
  if (definition.effect === 'lines') backgroundImage = `linear-gradient(${alphaColor} 1px, transparent 1px)`;
  if (definition.effect === 'noise') {
    backgroundImage = `repeating-radial-gradient(circle at 20% 30%, ${alphaColor} 0 0.7px, transparent 0.8px 4px)`;
    backgroundSize = `${Math.max(12, definition.scale)}px ${Math.max(12, definition.scale)}px`;
  }
  if (definition.effect === 'gradient-flow' || definition.effect === 'aurora') {
    return <AmbientBackground definition={definition} reducedMotion={reducedMotion} />;
  }

  return <div aria-hidden="true" data-background-effect={definition.effect} style={{ ...layerStyle, backgroundImage, backgroundSize }}></div>;
}

function AmbientBackground({ definition, reducedMotion }: { definition: AppearanceBackgroundDefinition; reducedMotion: boolean }) {
  const aurora = definition.effect === 'aurora';
  const duration = 28 / Math.max(0.15, definition.speed);
  return (
    <div
      aria-hidden="true"
      data-background-effect={definition.effect}
      style={{ ...layerStyle, opacity: definition.opacity * (0.7 + definition.intensity * 0.3) }}
    >
      {[0, 1, 2].map((index) => {
        const color = definition.colors[index % Math.min(2, definition.colors.length)] ?? 'var(--lk-accent)';
        return (
          <div
            key={index}
            style={{
              position: 'absolute',
              width: aurora ? '115%' : '85%',
              height: aurora ? '38%' : '95%',
              left: aurora ? '-8%' : index === 1 ? '55%' : '-40%',
              top: aurora ? `${-20 + index * 11}%` : index === 1 ? '38%' : `${-45 + index * 24}%`,
              borderRadius: '50%',
              background: aurora
                ? `radial-gradient(ellipse at center, transparent 36%, color-mix(in oklab, ${color} 65%, transparent) 52%, transparent 70%)`
                : `radial-gradient(ellipse at center, color-mix(in oklab, ${color} 75%, transparent), transparent 70%)`,
              filter: aurora ? 'blur(24px)' : 'blur(32px)',
              transform: `rotate(${-18 + index * 12}deg)`,
              animation: reducedMotion
                ? 'none'
                : `lk-ambient-${aurora ? 'ribbon' : 'light'} ${duration + index * 17}s ease-in-out ${-index * 23}s infinite alternate`,
            }}
          />
        );
      })}
      <style>{`
        @keyframes lk-ambient-light { from { translate: -2% -2%; } to { translate: 8% 6%; } }
        @keyframes lk-ambient-ribbon { from { translate: -3% -4%; rotate: -4deg; } to { translate: 4% 8%; rotate: 5deg; } }
      `}</style>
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
  const activityRef = useRef(activity);
  activityRef.current = activity;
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
    let energy = ACTIVITY_ENERGY[activityRef.current];
    let previousTime = 0;
    let elapsed = 0;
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
      else {
        const delta = previousTime ? Math.min(100, time - previousTime) / 1000 : 0;
        previousTime = time;
        energy += (ACTIVITY_ENERGY[activityRef.current] - energy) * (1 - Math.exp(-delta / 2));
        elapsed += delta * (1 + energy * 0.25);
        drawOrb(context, width, height, elapsed, definition, colors, energy);
      }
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
  }, [definition, reducedMotion]);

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
    context.globalAlpha = definition.opacity * (0.45 + (index % 4) * 0.18);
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
  energy: number,
) {
  const radius = Math.min(width, height) * (0.3 + definition.scale / 900);
  const x = width * 0.94 + Math.sin(time * definition.speed * 0.12) * width * 0.025;
  const y = height * 0.2 + Math.cos(time * definition.speed * 0.1) * height * 0.035;
  context.save();
  context.globalAlpha = definition.opacity * (0.5 + energy * definition.intensity * 0.18);
  for (let index = 0; index < 2; index++) {
    const cx = x - index * radius * 0.35;
    const cy = y + index * radius * 0.55;
    const gradient = context.createRadialGradient(cx, cy, 0, cx, cy, radius);
    gradient.addColorStop(0, colors[index % colors.length] ?? '#8f46c7');
    gradient.addColorStop(1, 'transparent');
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  }
  context.restore();
}
