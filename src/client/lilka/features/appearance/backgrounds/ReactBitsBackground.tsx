// @ts-nocheck
import type { CSSProperties } from 'react';
import { lazy, Suspense } from 'react';
import type { AppearanceBackgroundDefinition, AppearanceBackgroundEffect } from '@/server/shared/schemas/appearance-schemas';
import { resolveBackgroundColor, resolveBackgroundColors } from './resolveBackgroundColor';

const layerStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  overflow: 'hidden',
  pointerEvents: 'none',
  userSelect: 'none',
  zIndex: 0,
};

const Aurora = lazy(() => import('@/client/lilka/components/react-bits/Aurora/Aurora.js'));
const SoftAurora = lazy(() => import('@/client/lilka/components/react-bits/SoftAurora/SoftAurora.js'));
const Particles = lazy(() => import('@/client/lilka/components/react-bits/Particles/Particles.js'));
const Plasma = lazy(() => import('@/client/lilka/components/react-bits/Plasma/Plasma.js'));
const Grainient = lazy(() => import('@/client/lilka/components/react-bits/Grainient/Grainient.js'));
const LightRays = lazy(() => import('@/client/lilka/components/react-bits/LightRays/LightRays.js'));
const Waves = lazy(() => import('@/client/lilka/components/react-bits/Waves/Waves.js'));
const Threads = lazy(() => import('@/client/lilka/components/react-bits/Threads/Threads.js'));
const RippleGrid = lazy(() => import('@/client/lilka/components/react-bits/RippleGrid/RippleGrid.js'));

const REACT_BITS_EFFECTS = new Set<AppearanceBackgroundEffect>([
  'rb-aurora',
  'rb-soft-aurora',
  'rb-particles',
  'rb-plasma',
  'rb-grainient',
  'rb-light-rays',
  'rb-waves',
  'rb-threads',
  'rb-ripple-grid',
]);

export function isReactBitsBackgroundEffect(effect: AppearanceBackgroundEffect): boolean {
  return REACT_BITS_EFFECTS.has(effect);
}

function rgbTriplet(hex: string): [number, number, number] {
  const normalized = resolveBackgroundColor(hex);
  const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(normalized);
  if (!match) return [0.56, 0.27, 0.78];
  return [parseInt(match[1], 16) / 255, parseInt(match[2], 16) / 255, parseInt(match[3], 16) / 255];
}

function ReactBitsBackgroundInner({ definition }: { definition: AppearanceBackgroundDefinition }) {
  const colors = resolveBackgroundColors(definition.colors, 3);
  const primary = colors[0];
  const secondary = colors[1] ?? primary;
  const tertiary = colors[2] ?? secondary;
  const speed = Math.max(0.05, definition.speed);
  const intensity = definition.intensity;

  switch (definition.effect) {
    case 'rb-aurora':
      return (
        <Aurora colorStops={[primary, secondary, tertiary]} amplitude={0.55 + intensity * 0.9} blend={0.35 + intensity * 0.35} speed={0.35 + speed * 0.8} />
      );
    case 'rb-soft-aurora':
      return (
        <SoftAurora
          color1={primary}
          color2={secondary}
          speed={0.25 + speed * 0.75}
          scale={0.8 + definition.scale / 128}
          brightness={0.35 + intensity * 0.55}
          enableMouseInteraction={definition.reactive}
        />
      );
    case 'rb-particles':
      return (
        <Particles
          particleColors={colors}
          speed={0.25 + speed * 0.9}
          particleCount={Math.round(120 + intensity * 220)}
          particleSpread={8 + definition.scale / 4}
          moveParticlesOnHover={definition.reactive}
          alphaParticles
          particleBaseSize={80 + definition.scale}
        />
      );
    case 'rb-plasma':
      return (
        <Plasma
          color={primary}
          speed={0.4 + speed * 0.9}
          opacity={0.75 + intensity * 0.25}
          scale={0.6 + definition.scale / 96}
          mouseInteractive={definition.reactive}
        />
      );
    case 'rb-grainient':
      return (
        <Grainient
          color1={primary}
          color2={secondary}
          color3={tertiary}
          timeSpeed={0.15 + speed * 0.55}
          warpStrength={0.25 + intensity * 0.45}
          grainAmount={0.08 + intensity * 0.12}
          saturation={0.85 + intensity * 0.35}
        />
      );
    case 'rb-light-rays':
      return (
        <LightRays
          raysColor={primary}
          raysSpeed={0.4 + speed * 0.8}
          lightSpread={0.6 + intensity * 0.5}
          rayLength={1.1 + intensity * 0.6}
          followMouse={definition.reactive}
          noiseAmount={0.04 + intensity * 0.08}
        />
      );
    case 'rb-waves':
      return (
        <Waves
          lineColor={primary}
          backgroundColor="transparent"
          waveSpeedX={0.004 + speed * 0.012}
          waveSpeedY={0.002 + speed * 0.008}
          waveAmpX={12 + definition.scale * 0.45}
          waveAmpY={8 + definition.scale * 0.25}
          xGap={8 + Math.round(definition.scale / 4)}
          yGap={16 + Math.round(definition.scale / 2)}
        />
      );
    case 'rb-threads':
      return (
        <Threads color={rgbTriplet(primary)} amplitude={0.8 + intensity * 1.4} distance={0.1 + speed * 0.12} enableMouseInteraction={definition.reactive} />
      );
    case 'rb-ripple-grid':
      return (
        <RippleGrid
          gridColor={primary}
          opacity={0.55 + intensity * 0.45}
          rippleIntensity={0.03 + intensity * 0.06}
          gridSize={6 + definition.scale / 8}
          glowIntensity={0.05 + intensity * 0.12}
          mouseInteraction={definition.reactive}
        />
      );
    default:
      return null;
  }
}

export function ReactBitsBackground({ definition, reducedMotion }: { definition: AppearanceBackgroundDefinition; reducedMotion: boolean }) {
  if (!isReactBitsBackgroundEffect(definition.effect) || reducedMotion) return null;

  return (
    <div
      aria-hidden="true"
      data-background-effect={definition.effect}
      data-background-renderer="react-bits"
      style={{ ...layerStyle, opacity: definition.opacity }}
    >
      <Suspense fallback={null}>
        <ReactBitsBackgroundInner definition={definition} />
      </Suspense>
    </div>
  );
}
