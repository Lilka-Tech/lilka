import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Card } from '@/client/lilka/components/molecules/Card';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { nativeBackgroundCopy } from '@/client/lilka/features/appearance/native-background-copy';
import { BackgroundCanvas } from '@/client/lilka/features/appearance/backgrounds/BackgroundCanvas';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import {
  type AppearanceBackgroundActivity,
  type AppearanceBackgroundDefinition,
  AppearanceBackgroundDefinitionSchema,
  type AppearanceBackgroundEffect,
} from '@/server/shared/schemas/appearance-schemas';

const DEFAULT_ACTIVE_BACKGROUND_NAME = 'O meu passado';

export const BACKGROUNDS_STORAGE_KEY = 'lilka:background-presets';
export const ACTIVE_BACKGROUND_STORAGE_KEY = 'lilka:active-background';
export const BACKGROUNDS_MIGRATION_KEY = 'lilka:background-presets-migrated-v2';

type BackgroundRecord = {
  id: string;
  name: string;
  description: string | null;
  definition: AppearanceBackgroundDefinition;
  isBuiltin: boolean;
  isActive: boolean;
};

const EFFECT_LABELS: Partial<Record<AppearanceBackgroundEffect, string>> = {
  none: uiText('appearance.no.effect.4f5d26'),
  dots: uiText('components.dots.bcb13b'),
  grid: uiText('components.grid.aecc49'),
  lines: uiText('components.lines.96ac96'),
  noise: 'Noise',
  'rb-aurora': uiText('appearance.react.bits.aurora.a1b2c1'),
  'rb-soft-aurora': uiText('appearance.react.bits.soft-aurora.a1b2c2'),
  'rb-particles': uiText('appearance.react.bits.particles.a1b2c3'),
  'rb-plasma': uiText('appearance.react.bits.plasma.a1b2c4'),
  'rb-grainient': uiText('appearance.react.bits.grainient.a1b2c5'),
  'rb-light-rays': uiText('appearance.react.bits.light-rays.a1b2c6'),
  'rb-waves': uiText('appearance.react.bits.waves.a1b2c7'),
  'rb-threads': uiText('appearance.react.bits.threads.a1b2c8'),
};

function mapBackgrounds(data: unknown): BackgroundRecord[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((value) => {
    if (!value || typeof value !== 'object') return [];
    const item = value as Record<string, unknown>;
    const parsed = AppearanceBackgroundDefinitionSchema.safeParse(item.definition);
    if (!parsed.success || typeof item.id !== 'string' || typeof item.name !== 'string') return [];
    return [
      {
        id: item.id,
        name: item.name,
        description: typeof item.description === 'string' ? item.description : null,
        definition: parsed.data,
        isBuiltin: item.isBuiltin === true,
        isActive: item.isActive === true,
      },
    ];
  });
}

function sortBackgrounds(items: BackgroundRecord[]): BackgroundRecord[] {
  const priority = (name: string, definition: AppearanceBackgroundDefinition) => {
    if (name === 'Sem efeito') return -1;
    if (name === DEFAULT_ACTIVE_BACKGROUND_NAME) return 0;
    if (definition.renderer === 'css') return 1;
    return 2;
  };
  return [...items].sort((left, right) => {
    const byPriority = priority(left.name, left.definition) - priority(right.name, right.definition);
    if (byPriority !== 0) return byPriority;
    return left.name.localeCompare(right.name, 'pt');
  });
}

export function BackgroundManager() {
  const utils = trpc.useUtils();
  const backgroundsQuery = trpc.appearanceBackgroundRouter.queryAppearanceBackgrounds.useQuery();
  const activeQuery = trpc.appearanceBackgroundRouter.queryActiveAppearanceBackground.useQuery();
  const activateMutation = trpc.appearanceBackgroundRouter.activateAppearanceBackground.useMutation();
  const backgrounds = useMemo(() => sortBackgrounds(mapBackgrounds(backgroundsQuery.data)), [backgroundsQuery.data]);
  const activeId = typeof activeQuery.data?.id === 'string' ? activeQuery.data.id : backgrounds.find((item) => item.isActive)?.id;
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const migrationStarted = useRef(false);
  const busy = activateMutation.isPending;

  const refresh = async () => {
    await Promise.all([
      utils.appearanceBackgroundRouter.queryAppearanceBackgrounds.invalidate(),
      utils.appearanceBackgroundRouter.queryActiveAppearanceBackground.invalidate(),
    ]);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: migration runs once per mount.
  useEffect(() => {
    if (backgroundsQuery.isLoading || migrationStarted.current || backgrounds.length === 0) return;
    migrationStarted.current = true;
    void migrateLegacyBackgrounds(backgrounds, (id) => activateMutation.mutateAsync({ id }))
      .then((migrated) => {
        if (migrated) return refresh();
      })
      .catch(() => {
        migrationStarted.current = false;
      });
  }, [backgrounds.length, backgroundsQuery.isLoading]);

  const apply = async (item: BackgroundRecord) => {
    setError(null);
    try {
      const active = await activateMutation.mutateAsync({ id: item.id });
      utils.appearanceBackgroundRouter.queryActiveAppearanceBackground.setData(undefined, active);
      utils.appearanceBackgroundRouter.queryAppearanceBackgrounds.setData(undefined, (previous) =>
        previous?.map((background) => ({ ...background, isActive: background.id === active.id })),
      );
      setMessage(uiText('console.background.applied.0dc781', { value0: item.name }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : uiText('console.could.not.apply.the.background.06ba7b'));
    }
  };

  const gridItems: ConsoleCatalogGridItem[] = backgrounds.map((item) => ({
    id: item.id,
    ...nativeBackgroundCopy(item),
    meta: `${EFFECT_LABELS[item.definition.effect] ?? item.definition.effect} · ${uiText('components.native.fc6624')}`,
    iconNode: <BackgroundPreview definition={item.definition} activity="thinking" />,
    badges: (
      <>
        {activeId === item.id ? <Chip tone="ok">{uiText('components.active.4d5335')}</Chip> : null}
        {item.definition.renderer === 'react-bits' ? <Chip tone="info">{uiText('appearance.react.bits.badge.9c5d43')}</Chip> : null}
      </>
    ),
    footer: (
      <Button size="sm" variant={activeId === item.id ? 'default' : 'primary'} disabled={busy || activeId === item.id} onClick={() => void apply(item)}>
        {activeId === item.id ? uiText('components.selected.995a3d') : uiText('components.apply.4ac3b3')}
      </Button>
    ),
  }));

  return (
    <Card
      title={uiText('console.available.backgrounds.d98009')}
      subtitle={uiText('console.installed.items.025314', { value0: backgrounds.length })}
      right={<Chip>{backgrounds.length}</Chip>}
      pad
    >
      {error ? (
        <InlineStatus tone="error" compact>
          {error}
        </InlineStatus>
      ) : null}
      {message ? (
        <InlineStatus tone="success" compact>
          {message}
        </InlineStatus>
      ) : null}
      <ConsoleCatalogGrid
        items={gridItems}
        isLoading={backgroundsQuery.isLoading}
        errorMessage={backgroundsQuery.error?.message ?? activeQuery.error?.message ?? null}
        showSearch={false}
        ariaLabel={uiText('console.available.backgrounds.d98009')}
      />
    </Card>
  );
}

function BackgroundPreview({ definition }: { definition: AppearanceBackgroundDefinition; activity: AppearanceBackgroundActivity }) {
  return (
    <div
      style={{
        width: 54,
        height: 42,
        borderRadius: 8,
        border: '1px solid var(--lk-border)',
        overflow: 'hidden',
        position: 'relative',
        background: 'var(--lk-bg-2)',
        flexShrink: 0,
      }}
    >
      {/* Catalog thumbnails stay static: mounting every animated preset creates
          multiple competing WebGL contexts before a background is selected. */}
      {['dots', 'grid', 'lines', 'noise'].includes(definition.effect) ? (
        <BackgroundCanvas definition={definition} activity="idle" />
      ) : (
        <div
          data-background-preview={definition.effect}
          style={{
            position: 'absolute',
            inset: 0,
            opacity: Math.max(0.35, definition.opacity),
            background:
              definition.effect === 'none'
                ? 'transparent'
                : `radial-gradient(ellipse at 25% 25%, ${definition.colors[0] ?? 'var(--lk-accent)'}, transparent 75%), radial-gradient(ellipse at 85% 85%, ${definition.colors[1] ?? 'var(--lk-accent-2)'}, transparent 75%)`,
          }}
        />
      )}
    </div>
  );
}

export async function migrateLegacyBackgrounds(backgrounds: BackgroundRecord[], activate: (id: string) => Promise<unknown>): Promise<boolean> {
  try {
    if (localStorage.getItem(BACKGROUNDS_MIGRATION_KEY) === 'true') return false;
    const hadLegacy = localStorage.getItem(BACKGROUNDS_STORAGE_KEY) !== null || localStorage.getItem(ACTIVE_BACKGROUND_STORAGE_KEY) !== null;
    if (!hadLegacy) {
      localStorage.setItem(BACKGROUNDS_MIGRATION_KEY, 'true');
      return false;
    }

    const preferred = backgrounds.find((item) => item.name === DEFAULT_ACTIVE_BACKGROUND_NAME) ?? backgrounds.find((item) => item.isActive) ?? backgrounds[0];
    if (preferred) await activate(preferred.id);

    localStorage.setItem(BACKGROUNDS_MIGRATION_KEY, 'true');
    localStorage.removeItem(BACKGROUNDS_STORAGE_KEY);
    localStorage.removeItem(ACTIVE_BACKGROUND_STORAGE_KEY);
    return true;
  } catch {
    throw new Error(uiText('console.could.not.migrate.local.backgrounds.f5bafa'));
  }
}
