import { Injectable, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AppearanceBackgroundDefinition, AppearanceBackgroundEffect } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceBackgroundRepository } from '../../domain/repositories/appearance-background.repository';

type Preset = { name: string; description: string; definition: AppearanceBackgroundDefinition };

export const DEFAULT_ACTIVE_BACKGROUND_NAME = 'O meu passado';

/** Accent tokens only — decorative backgrounds stay in the theme accent family. */
const THEME_COLORS = ['var(--lk-accent)', 'var(--lk-accent-2)', 'var(--lk-accent)'] as const;

function themeColors(count: 1 | 2 | 3 | 4 = 3): string[] {
  return [...THEME_COLORS].slice(0, count);
}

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
  speed: 0.25,
  reactive: false,
  ...overrides,
});

export const BUILTIN_BACKGROUND_PRESETS: readonly Preset[] = [
  {
    name: 'Sem efeito',
    description: 'Mantém as superfícies originais do Lilka, sem camada decorativa.',
    definition: definition('none', 'none', 'css', ['var(--lk-accent)'], { opacity: 0, speed: 0 }),
  },
  {
    name: DEFAULT_ACTIVE_BACKGROUND_NAME,
    description: 'Fundo pessoal padrão do Lilka — pontos sutis nas cores do tema ativo.',
    definition: definition('dots', 'static', 'css', themeColors(3), {
      opacity: 0.16,
      scale: 18,
      speed: 0,
    }),
  },
  {
    name: 'Pontos sutis',
    description: 'Uma malha discreta de pontos.',
    definition: definition('dots', 'static', 'css', ['var(--lk-accent)'], { opacity: 0.16, scale: 18, speed: 0 }),
  },
  {
    name: 'Grade técnica',
    description: 'Grade regular para o workspace.',
    definition: definition('grid', 'static', 'css', ['var(--lk-accent)'], { opacity: 0.11, speed: 0 }),
  },
  {
    name: 'Linhas',
    description: 'Linhas horizontais suaves.',
    definition: definition('lines', 'static', 'css', ['var(--lk-accent)'], { opacity: 0.12, scale: 20, speed: 0 }),
  },
  {
    name: 'Noise',
    description: 'Textura granular de baixa intensidade.',
    definition: definition('noise', 'static', 'css', ['var(--lk-accent)'], { opacity: 0.08, scale: 32, speed: 0 }),
  },
  {
    name: 'Aurora (React Bits)',
    description: 'Faixas WebGL suaves do catálogo React Bits.',
    definition: definition('rb-aurora', 'ambient', 'react-bits', themeColors(3), {
      opacity: 0.38,
      speed: 0.18,
      intensity: 0.55,
    }),
  },
  {
    name: 'Soft Aurora (React Bits)',
    description: 'Aurora mais difusa, reage ao ponteiro.',
    definition: definition('rb-soft-aurora', 'ambient', 'react-bits', themeColors(3), {
      opacity: 0.45,
      reactive: true,
      intensity: 0.6,
      speed: 0.2,
    }),
  },
  {
    name: 'Partículas WebGL (React Bits)',
    description: 'Campo de partículas 3D leve com hover opcional.',
    definition: definition('rb-particles', 'ambient', 'react-bits', themeColors(3), {
      opacity: 0.32,
      reactive: true,
      intensity: 0.5,
      scale: 36,
      speed: 0.2,
    }),
  },
  {
    name: 'Plasma (React Bits)',
    description: 'Plasma fluido com brilho reativo.',
    definition: definition('rb-plasma', 'ambient', 'react-bits', ['var(--lk-accent)'], {
      opacity: 0.5,
      reactive: true,
      speed: 0.28,
    }),
  },
  {
    name: 'Grainient (React Bits)',
    description: 'Gradiente granulado em movimento lento.',
    definition: definition('rb-grainient', 'ambient', 'react-bits', themeColors(3), {
      opacity: 0.55,
      intensity: 0.65,
      speed: 0.15,
    }),
  },
  {
    name: 'Raios (React Bits)',
    description: 'Feixes de luz volumétricos a partir do topo.',
    definition: definition('rb-light-rays', 'ambient', 'react-bits', ['var(--lk-accent)'], {
      opacity: 0.28,
      reactive: true,
      intensity: 0.7,
      speed: 0.22,
    }),
  },
  {
    name: 'Ondas (React Bits)',
    description: 'Linhas onduladas em canvas 2D.',
    definition: definition('rb-waves', 'ambient', 'react-bits', ['var(--lk-accent)'], { opacity: 0.22, scale: 28, speed: 0.2 }),
  },
  {
    name: 'Threads (React Bits)',
    description: 'Fios luminosos WebGL; segue o mouse quando reativo.',
    definition: definition('rb-threads', 'ambient', 'react-bits', ['var(--lk-accent)'], {
      opacity: 0.35,
      reactive: true,
      speed: 0.25,
    }),
  },
] as const;

export const BUILTIN_BACKGROUND_PRESET_COUNT = BUILTIN_BACKGROUND_PRESETS.length;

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

    await this.reconcileDuplicateActiveBackgrounds();

    let active = false;
    for (const preset of BUILTIN_BACKGROUND_PRESETS) {
      const existing = await this.repository.findByName(preset.name);
      if (existing) {
        active ||= existing.isActive;
        await this.repository.update(existing.id, { ...preset, isBuiltin: true, isActive: existing.isActive });
      } else {
        const shouldActivate = !active && preset.name === DEFAULT_ACTIVE_BACKGROUND_NAME;
        const created = await this.repository.create({
          ...preset,
          marketplaceId: null,
          preview: null,
          isBuiltin: true,
          isActive: false,
        });
        if (shouldActivate) {
          await this.repository.activate(created.id);
          active = true;
        }
      }
    }
    await this.removeRetiredBackgrounds();

    const currentActive = await this.repository.list().then((rows) => rows.find((row) => row.isActive));
    if (!currentActive) {
      const fallback = await this.repository.findByName(DEFAULT_ACTIVE_BACKGROUND_NAME);
      if (fallback) await this.repository.activate(fallback.id);
    }
  }

  /** SQLite allows at most one row with isActive=1 (partial unique index). */
  private async reconcileDuplicateActiveBackgrounds(): Promise<void> {
    const rows = await this.repository.list();
    const actives = rows.filter((row) => row.isActive);
    if (actives.length <= 1) return;
    const keep = actives.reduce((latest, row) => (row.updatedAt > latest.updatedAt ? row : latest));
    for (const row of actives) {
      if (row.id === keep.id) continue;
      await this.repository.update(row.id, { isActive: false });
    }
  }

  private async removeRetiredBackgrounds(): Promise<void> {
    const allowed = new Set(BUILTIN_BACKGROUND_PRESETS.map((preset) => preset.name));
    const rows = await this.repository.list();
    const defaultRow = rows.find((row) => row.name === DEFAULT_ACTIVE_BACKGROUND_NAME);

    for (const row of rows) {
      // Only stale built-in presets are retired. User-created and marketplace
      // backgrounds must survive restarts.
      const retired = row.isBuiltin && !allowed.has(row.name);
      if (!retired) continue;
      if (row.isActive && defaultRow) {
        await this.repository.activate(defaultRow.id);
      }
      await this.repository.delete(row.id);
    }
  }
}
