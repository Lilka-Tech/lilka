import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Card } from '@/client/lilka/components/molecules/Card';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { nativeBackgroundCopy } from '@/client/lilka/features/appearance/native-background-copy';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import {
  type AppearanceBackgroundDefinition,
  AppearanceBackgroundDefinitionSchema,
  type AppearanceBackgroundEffect,
} from '@/server/shared/schemas/appearance-schemas';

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
  const busy = activateMutation.isPending;

  const apply = async (item: BackgroundRecord) => {
    setError(null);
    try {
      const active = await activateMutation.mutateAsync({ id: item.id });
      utils.appearanceBackgroundRouter.queryActiveAppearanceBackground.setData(undefined, active);
      utils.appearanceBackgroundRouter.queryAppearanceBackgrounds.setData(undefined, (previous) =>
        previous?.map((background) => ({ ...background, isActive: background.id === active.id })),
      );
      setMessage(uiText('console.background.applied.0dc781', { value0: nativeBackgroundCopy(item).name }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : uiText('console.could.not.apply.the.background.06ba7b'));
    }
  };

  const gridItems: ConsoleCatalogGridItem[] = backgrounds.map((item) => ({
    id: item.id,
    ...nativeBackgroundCopy(item),
    meta: `${EFFECT_LABELS[item.definition.effect] ?? item.definition.effect} · ${uiText('components.native.fc6624')}`,
    badges: <>{activeId === item.id ? <Chip tone="ok">{uiText('components.active.4d5335')}</Chip> : null}</>,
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
      <Stack gap={12}>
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
      </Stack>
    </Card>
  );
}
