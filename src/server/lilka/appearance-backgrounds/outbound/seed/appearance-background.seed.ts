import { Injectable, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AppearanceBackgroundDefinition, AppearanceBackgroundEffect } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceBackgroundRepository } from '../../domain/repositories/appearance-background.repository';

type Preset = { name: string; description: string; definition: AppearanceBackgroundDefinition };

const definition = (
  effect: AppearanceBackgroundEffect,
  kind: AppearanceBackgroundDefinition['kind'],
  renderer: AppearanceBackgroundDefinition['renderer'],
  colors: string[],
  overrides: Partial<AppearanceBackgroundDefinition> = {},
): AppearanceBackgroundDefinition => ({
  manifestVersion: '1.0',
  effect,
  kind,
  renderer,
  colors,
  opacity: 0.18,
  scale: 24,
  intensity: 0.5,
  speed: 0.5,
  reactive: effect === 'orb',
  ...overrides,
});

export const BUILTIN_BACKGROUND_PRESETS: readonly Preset[] = [
  {
    name: 'Sem efeito',
    description: 'Mantém as superfícies originais do Lilka.',
    definition: definition('none', 'none', 'css', ['var(--lk-accent)'], { opacity: 0 }),
  },
  {
    name: 'Pontos sutis',
    description: 'Uma malha discreta de pontos.',
    definition: definition('dots', 'static', 'css', ['var(--lk-accent)'], { opacity: 0.16, scale: 18 }),
  },
  {
    name: 'Grade técnica',
    description: 'Grade regular para o workspace.',
    definition: definition('grid', 'static', 'css', ['var(--lk-accent)'], { opacity: 0.11 }),
  },
  {
    name: 'Linhas',
    description: 'Linhas horizontais suaves.',
    definition: definition('lines', 'static', 'css', ['var(--lk-accent)'], { opacity: 0.12, scale: 20 }),
  },
  {
    name: 'Noise',
    description: 'Textura granular de baixa intensidade.',
    definition: definition('noise', 'static', 'css', ['var(--lk-accent)'], { opacity: 0.08, scale: 32 }),
  },
  {
    name: 'Gradiente fluido',
    description: 'Luzes difusas que se movem lentamente pelas bordas.',
    definition: definition('gradient-flow', 'ambient', 'css', ['var(--lk-accent)', 'var(--lk-info)', 'var(--lk-bg)'], { opacity: 0.34, speed: 0.35 }),
  },
  {
    name: 'Aurora',
    description: 'Faixas de luz suaves que ondulam no topo.',
    definition: definition('aurora', 'ambient', 'css', ['var(--lk-accent)', 'var(--lk-info)', 'var(--lk-ok)'], { opacity: 0.3, speed: 0.28 }),
  },
  {
    name: 'Partículas',
    description: 'Partículas lentas no canvas.',
    definition: definition('particles', 'ambient', 'canvas2d', ['var(--lk-accent)', 'var(--lk-info)'], { opacity: 0.28, intensity: 0.45, speed: 0.4 }),
  },
  {
    name: 'Esfera viva',
    description: 'Halo difuso com movimento e luminosidade que acompanham suavemente a conversa.',
    definition: definition('orb', 'reactive', 'canvas2d', ['var(--lk-accent)', 'var(--lk-info)', 'var(--lk-ok)'], {
      opacity: 0.5,
      intensity: 0.7,
      speed: 0.65,
      scale: 72,
    }),
  },
  {
    name: 'Aurora (React Bits)',
    description: 'Faixas WebGL suaves do catálogo React Bits.',
    definition: definition('rb-aurora', 'ambient', 'react-bits', ['var(--lk-accent)', 'var(--lk-info)', 'var(--lk-ok)'], {
      opacity: 0.38,
      speed: 0.35,
      intensity: 0.55,
    }),
  },
  {
    name: 'Soft Aurora (React Bits)',
    description: 'Aurora mais difusa, reage ao ponteiro.',
    definition: definition('rb-soft-aurora', 'ambient', 'react-bits', ['var(--lk-accent)', 'var(--lk-info)'], {
      opacity: 0.45,
      reactive: true,
      intensity: 0.6,
    }),
  },
  {
    name: 'Partículas WebGL (React Bits)',
    description: 'Campo de partículas 3D leve com hover opcional.',
    definition: definition('rb-particles', 'ambient', 'react-bits', ['var(--lk-accent)', 'var(--lk-info)'], {
      opacity: 0.32,
      reactive: true,
      intensity: 0.5,
      scale: 36,
    }),
  },
  {
    name: 'Plasma (React Bits)',
    description: 'Plasma fluido com brilho reativo.',
    definition: definition('rb-plasma', 'ambient', 'react-bits', ['var(--lk-accent)'], { opacity: 0.5, reactive: true, speed: 0.55 }),
  },
  {
    name: 'Grainient (React Bits)',
    description: 'Gradiente granulado em movimento lento.',
    definition: definition('rb-grainient', 'ambient', 'react-bits', ['var(--lk-accent)', 'var(--lk-info)', 'var(--lk-bg-2)'], {
      opacity: 0.55,
      intensity: 0.65,
    }),
  },
  {
    name: 'Raios (React Bits)',
    description: 'Feixes de luz volumétricos a partir do topo.',
    definition: definition('rb-light-rays', 'ambient', 'react-bits', ['var(--lk-accent)'], { opacity: 0.28, reactive: true, intensity: 0.7 }),
  },
  {
    name: 'Ondas (React Bits)',
    description: 'Linhas onduladas em canvas 2D.',
    definition: definition('rb-waves', 'ambient', 'react-bits', ['var(--lk-accent)'], { opacity: 0.22, scale: 28, speed: 0.4 }),
  },
  {
    name: 'Threads (React Bits)',
    description: 'Fios luminosos WebGL; segue o mouse quando reativo.',
    definition: definition('rb-threads', 'ambient', 'react-bits', ['var(--lk-accent)'], { opacity: 0.35, reactive: true, speed: 0.5 }),
  },
  {
    name: 'Ripple Grid (React Bits)',
    description: 'Grade com ondas ao passar o ponteiro.',
    definition: definition('rb-ripple-grid', 'reactive', 'react-bits', ['var(--lk-accent)'], {
      opacity: 0.4,
      reactive: true,
      scale: 40,
      intensity: 0.65,
    }),
  },
];

@Injectable()
export class AppearanceBackgroundSeed implements OnModuleInit {
  constructor(
    private readonly dataSource: DataSource,
    private readonly repository: AppearanceBackgroundRepository,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(`CREATE TABLE IF NOT EXISTS "appearance_background_entity" (
        "id" varchar PRIMARY KEY NOT NULL,
        "marketplaceId" varchar,
        "name" varchar NOT NULL,
        "description" text,
        "definition" text NOT NULL,
        "preview" text,
        "isBuiltin" boolean NOT NULL DEFAULT 0,
        "isActive" boolean NOT NULL DEFAULT 0,
        "createdAt" datetime NOT NULL DEFAULT (datetime('now')),
        "updatedAt" datetime NOT NULL DEFAULT (datetime('now'))
      )`);
    await this.dataSource.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS "idx_appearance_background_active_unique" ON "appearance_background_entity" ("isActive") WHERE "isActive" = 1',
    );
    await this.dataSource.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS "idx_appearance_background_marketplace_unique" ON "appearance_background_entity" ("marketplaceId") WHERE "marketplaceId" IS NOT NULL',
    );

    let active = false;
    for (const preset of BUILTIN_BACKGROUND_PRESETS) {
      const existing = await this.repository.findByName(preset.name);
      if (existing) {
        active ||= existing.isActive;
        await this.repository.update(existing.id, { ...preset, isBuiltin: true, isActive: existing.isActive });
      } else {
        const shouldActivate = !active && preset.definition.effect === 'none';
        await this.repository.create({ ...preset, marketplaceId: null, preview: null, isBuiltin: true, isActive: shouldActivate });
        active ||= shouldActivate;
      }
    }
    if (!active) {
      const none = await this.repository.findByName('Sem efeito');
      if (none) await this.repository.update(none.id, { isActive: true });
    }
  }
}
