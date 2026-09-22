import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card, CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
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

export const BACKGROUNDS_STORAGE_KEY = 'lilka:background-presets';
export const ACTIVE_BACKGROUND_STORAGE_KEY = 'lilka:active-background';
export const BACKGROUNDS_MIGRATION_KEY = 'lilka:background-presets-migrated-v1';

type BackgroundRecord = {
  id: string;
  name: string;
  description: string | null;
  definition: AppearanceBackgroundDefinition;
  isBuiltin: boolean;
  isActive: boolean;
};
type Filter = 'all' | 'static' | 'ambient' | 'reactive' | 'custom';

const EFFECT_LABELS: Record<AppearanceBackgroundEffect, string> = {
  none: uiText('appearance.no.effect.4f5d26'),
  dots: uiText('components.dots.bcb13b'),
  grid: uiText('components.grid.aecc49'),
  lines: uiText('components.lines.96ac96'),
  noise: 'Noise',
  'gradient-flow': uiText('components.fluid.gradient.480c94'),
  aurora: 'Aurora',
  particles: uiText('console.particles.a51cf1'),
  orb: uiText('components.living.sphere.3b501d'),
  'rb-aurora': uiText('appearance.react.bits.aurora.a1b2c1'),
  'rb-soft-aurora': uiText('appearance.react.bits.soft-aurora.a1b2c2'),
  'rb-particles': uiText('appearance.react.bits.particles.a1b2c3'),
  'rb-plasma': uiText('appearance.react.bits.plasma.a1b2c4'),
  'rb-grainient': uiText('appearance.react.bits.grainient.a1b2c5'),
  'rb-light-rays': uiText('appearance.react.bits.light-rays.a1b2c6'),
  'rb-waves': uiText('appearance.react.bits.waves.a1b2c7'),
  'rb-threads': uiText('appearance.react.bits.threads.a1b2c8'),
  'rb-ripple-grid': uiText('appearance.react.bits.ripple-grid.a1b2c9'),
};

function makeDefinition(
  effect: AppearanceBackgroundEffect,
  kind: AppearanceBackgroundDefinition['kind'],
  renderer: AppearanceBackgroundDefinition['renderer'],
  reactive: boolean,
): AppearanceBackgroundDefinition {
  return {
    manifestVersion: '1.0',
    effect,
    kind,
    renderer,
    colors: ['#8f46c7', '#3b9eff', '#22c55e'],
    opacity: effect === 'none' ? 0 : 0.22,
    scale: effect === 'orb' ? 72 : 24,
    intensity: 0.5,
    speed: 0.5,
    reactive,
  };
}

function makeReactBitsDefinition(
  effect: AppearanceBackgroundEffect,
  kind: AppearanceBackgroundDefinition['kind'],
  reactive: boolean,
  overrides: Partial<AppearanceBackgroundDefinition> = {},
): AppearanceBackgroundDefinition {
  return {
    manifestVersion: '1.0',
    effect,
    kind,
    renderer: 'react-bits',
    colors: ['var(--lk-accent)', 'var(--lk-info)', 'var(--lk-ok)'],
    opacity: 0.42,
    scale: 32,
    intensity: 0.55,
    speed: 0.45,
    reactive,
    ...overrides,
  };
}

const EFFECT_DEFAULTS: Record<AppearanceBackgroundEffect, AppearanceBackgroundDefinition> = {
  none: makeDefinition('none', 'none', 'css', false),
  dots: makeDefinition('dots', 'static', 'css', false),
  grid: makeDefinition('grid', 'static', 'css', false),
  lines: makeDefinition('lines', 'static', 'css', false),
  noise: makeDefinition('noise', 'static', 'css', false),
  'gradient-flow': makeDefinition('gradient-flow', 'ambient', 'css', false),
  aurora: makeDefinition('aurora', 'ambient', 'css', false),
  particles: makeDefinition('particles', 'ambient', 'canvas2d', false),
  orb: makeDefinition('orb', 'reactive', 'canvas2d', true),
  'rb-aurora': makeReactBitsDefinition('rb-aurora', 'ambient', false, { opacity: 0.38, speed: 0.35 }),
  'rb-soft-aurora': makeReactBitsDefinition('rb-soft-aurora', 'ambient', true, { opacity: 0.45, intensity: 0.6 }),
  'rb-particles': makeReactBitsDefinition('rb-particles', 'ambient', true, { opacity: 0.32, intensity: 0.5 }),
  'rb-plasma': makeReactBitsDefinition('rb-plasma', 'ambient', true, { opacity: 0.5, speed: 0.55 }),
  'rb-grainient': makeReactBitsDefinition('rb-grainient', 'ambient', false, { opacity: 0.55, intensity: 0.65 }),
  'rb-light-rays': makeReactBitsDefinition('rb-light-rays', 'ambient', true, { opacity: 0.28, intensity: 0.7 }),
  'rb-waves': makeReactBitsDefinition('rb-waves', 'ambient', false, { opacity: 0.22, scale: 28, speed: 0.4 }),
  'rb-threads': makeReactBitsDefinition('rb-threads', 'ambient', true, { opacity: 0.35, speed: 0.5 }),
  'rb-ripple-grid': makeReactBitsDefinition('rb-ripple-grid', 'reactive', true, { opacity: 0.4, scale: 40, intensity: 0.65 }),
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

export function BackgroundManager() {
  const utils = trpc.useUtils();
  const backgroundsQuery = trpc.appearanceBackgroundRouter.queryAppearanceBackgrounds.useQuery();
  const activeQuery = trpc.appearanceBackgroundRouter.queryActiveAppearanceBackground.useQuery();
  const saveMutation = trpc.appearanceBackgroundRouter.saveAppearanceBackground.useMutation();
  const activateMutation = trpc.appearanceBackgroundRouter.activateAppearanceBackground.useMutation();
  const deleteMutation = trpc.appearanceBackgroundRouter.deleteAppearanceBackground.useMutation();
  const backgrounds = useMemo(() => mapBackgrounds(backgroundsQuery.data), [backgroundsQuery.data]);
  const activeId = typeof activeQuery.data?.id === 'string' ? activeQuery.data.id : backgrounds.find((item) => item.isActive)?.id;
  const [filter, setFilter] = useState<Filter>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<BackgroundRecord>(() => createDraft());
  const [baseline, setBaseline] = useState(() => JSON.stringify(createDraft()));
  const [simulation, setSimulation] = useState<AppearanceBackgroundActivity>('thinking');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const migrationStarted = useRef(false);
  const busy = saveMutation.isPending || activateMutation.isPending || deleteMutation.isPending;
  const dirty = JSON.stringify(draft) !== baseline;

  const refresh = async () => {
    await Promise.all([
      utils.appearanceBackgroundRouter.queryAppearanceBackgrounds.invalidate(),
      utils.appearanceBackgroundRouter.queryActiveAppearanceBackground.invalidate(),
    ]);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: the migration is intentionally one-shot per mounted catalog.
  useEffect(() => {
    if (backgroundsQuery.isLoading || migrationStarted.current || backgrounds.length === 0) return;
    migrationStarted.current = true;
    void migrateLegacyBackgrounds(
      backgrounds,
      async (input) => {
        const saved = await saveMutation.mutateAsync(input);
        return { id: String(saved.id) };
      },
      (id) => activateMutation.mutateAsync({ id }),
    )
      .then((migrated) => {
        if (migrated) return refresh();
      })
      .catch(() => {
        migrationStarted.current = false;
      });
  }, [backgrounds.length, backgroundsQuery.isLoading]);

  const filtered = backgrounds.filter((item) => filter === 'all' || (filter === 'custom' ? !item.isBuiltin : item.definition.kind === filter));

  const selectForEdit = (item: BackgroundRecord) => {
    if (dirty && !window.confirm(uiText('console.discard.unsaved.changes.b61c62'))) return;
    const next = cloneRecord(item);
    setEditingId(item.id);
    setDraft(next);
    setBaseline(JSON.stringify(next));
    setMessage(null);
    setError(null);
  };
  const newBackground = (source?: BackgroundRecord) => {
    if (dirty && !window.confirm(uiText('console.discard.unsaved.changes.b61c62'))) return;
    const next = source
      ? { ...cloneRecord(source), id: '', name: uiText('console.copy.974dfd', { value0: source.name }), isBuiltin: false, isActive: false }
      : createDraft();
    setEditingId(null);
    setDraft(next);
    setBaseline(JSON.stringify(next));
    setMessage(null);
    setError(null);
  };
  const save = async () => {
    setError(null);
    setMessage(null);
    const parsed = AppearanceBackgroundDefinitionSchema.safeParse(draft.definition);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? uiText('console.invalid.configuration.41c077'));
    try {
      const saved = await saveMutation.mutateAsync({
        id: editingId,
        name: draft.name.trim(),
        description: draft.description,
        definition: parsed.data,
        preview: null,
      });
      await refresh();
      const mapped = mapBackgrounds([saved])[0];
      if (mapped) {
        setEditingId(mapped.id);
        setDraft(mapped);
        setBaseline(JSON.stringify(mapped));
      }
      setMessage(uiText('console.background.saved.use.apply.to.activate.it.1ade8f', { value0: String(saved.name ?? '') }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : uiText('console.could.not.save.the.background.b87131'));
    }
  };
  const apply = async (item: BackgroundRecord) => {
    setError(null);
    try {
      await activateMutation.mutateAsync({ id: item.id });
      await refresh();
      setMessage(uiText('console.background.applied.0dc781', { value0: item.name }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : uiText('console.could.not.apply.the.background.06ba7b'));
    }
  };
  const remove = async (item: BackgroundRecord) => {
    if (!window.confirm(uiText('console.remove.background.bbc6d2', { value0: item.name }))) return;
    setError(null);
    try {
      await deleteMutation.mutateAsync({ id: item.id });
      if (editingId === item.id) newBackground();
      await refresh();
      setMessage(uiText('console.background.removed.57ddb4', { value0: item.name }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : uiText('console.could.not.remove.the.background.50a6d9'));
    }
  };

  const gridItems: ConsoleCatalogGridItem[] = filtered.map((item) => ({
    id: item.id,
    name: item.name,
    description: item.description,
    meta: `${EFFECT_LABELS[item.definition.effect]} · ${item.isBuiltin ? uiText('components.native.fc6624') : uiText('components.custom.e9285c')}`,
    searchableText: `${item.definition.kind} ${item.definition.effect}`,
    iconNode: <BackgroundPreview definition={item.definition} activity="thinking" />,
    badges: (
      <>
        {activeId === item.id ? <Chip tone="ok">{uiText('components.active.4d5335')}</Chip> : null}
        {item.definition.renderer === 'react-bits' ? (
          <Chip tone="info">{uiText('appearance.react.bits.badge.9c5d43')}</Chip>
        ) : item.isBuiltin ? (
          <Chip>{uiText('components.native.fc6624')}</Chip>
        ) : (
          <Chip>custom</Chip>
        )}
      </>
    ),
    footer: (
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <Button size="sm" variant="ghost" onClick={() => newBackground(item)} disabled={busy}>
          {uiText('components.duplicate.c76882')}
        </Button>
        {!item.isBuiltin ? (
          <Button size="sm" variant="ghost" onClick={() => selectForEdit(item)} disabled={busy}>
            {uiText('chat.edit.2b5f23')}
          </Button>
        ) : null}
        {!item.isBuiltin && activeId !== item.id ? (
          <Button size="sm" variant="ghost" onClick={() => void remove(item)} disabled={busy}>
            {uiText('chat.remove.4bd4ea')}
          </Button>
        ) : null}
        <Button size="sm" variant={activeId === item.id ? 'default' : 'primary'} disabled={busy || activeId === item.id} onClick={() => void apply(item)}>
          {activeId === item.id ? uiText('components.selected.995a3d') : uiText('components.apply.4ac3b3')}
        </Button>
      </div>
    ),
  }));

  const updateDefinition = (partial: Partial<AppearanceBackgroundDefinition>) =>
    setDraft((current) => ({ ...current, definition: { ...current.definition, ...partial } }));
  const updateColor = (index: number, color: string) => {
    const colors = [...draft.definition.colors];
    colors[index] = color;
    updateDefinition({ colors });
  };
  const changeEffect = (effect: AppearanceBackgroundEffect) =>
    setDraft((current) => ({ ...current, definition: { ...EFFECT_DEFAULTS[effect], colors: [...current.definition.colors] } }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <Card
        title={uiText('console.available.backgrounds.d98009')}
        subtitle={uiText('console.installed.items.025314', { value0: backgrounds.length })}
        right={<Chip>{backgrounds.length}</Chip>}
        pad
      >
        <ConsoleCatalogGrid
          items={gridItems}
          isLoading={backgroundsQuery.isLoading}
          errorMessage={backgroundsQuery.error?.message ?? activeQuery.error?.message ?? null}
          searchPlaceholder={uiText('console.search.backgrounds.445bb0')}
          ariaLabel={uiText('console.available.backgrounds.d98009')}
          toolbar={<FilterToolbar value={filter} onChange={setFilter} onCreate={() => newBackground()} />}
        />
      </Card>
      <CollapsibleCard
        title={editingId ? uiText('console.edit.b10dc0', { value0: draft.name }) : uiText('console.create.background.c22d0a')}
        subtitle={dirty ? uiText('console.unsaved.changes.2dc981') : uiText('console.adjustable.preset.6f59c2')}
        pad
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 250px), 1fr))', gap: 18, minWidth: 0 }}>
          <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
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
            <Field label={uiText('account.name.13030d')}>
              <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
            </Field>
            <Field label={uiText('components.effect.2ec2e9')}>
              <select
                className="lk-select lk-control-compact"
                value={draft.definition.effect}
                onChange={(event) => changeEffect(event.target.value as AppearanceBackgroundEffect)}
              >
                {Object.entries(EFFECT_LABELS)
                  .filter(([effect]) => effect !== 'none')
                  .map(([effect, label]) => (
                    <option key={effect} value={effect}>
                      {label}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label={uiText('components.colors.8c42d3')}>
              <div style={{ display: 'flex', gap: 8 }}>
                {draft.definition.colors.slice(0, 3).map((color, index) => (
                  <input
                    // biome-ignore lint/suspicious/noArrayIndexKey: color controls are fixed positional slots.
                    key={`${index}-${color}`}
                    aria-label={uiText('console.color.b76f9e', { value0: index + 1 })}
                    type="color"
                    value={normalizeHex(color)}
                    onChange={(event) => updateColor(index, event.target.value)}
                    style={{ ...inputStyle, width: 48, padding: 2 }}
                  />
                ))}
              </div>
            </Field>
            <Range
              label={uiText('components.opacity.7c0996')}
              min={0}
              max={1}
              step={0.01}
              value={draft.definition.opacity}
              onChange={(opacity) => updateDefinition({ opacity })}
            />
            <Range
              label={uiText('components.scale.0a1628')}
              min={8}
              max={128}
              step={1}
              value={draft.definition.scale}
              onChange={(scale) => updateDefinition({ scale })}
            />
            {draft.definition.kind !== 'static' ? (
              <Range
                label={uiText('components.speed.18f4fe')}
                min={0}
                max={2}
                step={0.05}
                value={draft.definition.speed}
                onChange={(speed) => updateDefinition({ speed })}
              />
            ) : null}
            {draft.definition.renderer === 'canvas2d' ? (
              <Range
                label={uiText('components.intensity.38def7')}
                min={0}
                max={1}
                step={0.01}
                value={draft.definition.intensity}
                onChange={(intensity) => updateDefinition({ intensity })}
              />
            ) : null}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button size="sm" variant="ghost" disabled={!dirty || busy} onClick={() => setDraft(JSON.parse(baseline) as BackgroundRecord)}>
                {uiText('components.reset.41ba52')}
              </Button>
              <Button
                size="sm"
                variant="primary"
                leftIcon={<Icon name="Check" size="sm" />}
                disabled={!draft.name.trim() || !dirty || busy}
                onClick={() => void save()}
              >
                {uiText('chat.save.93bf2d')}
              </Button>
            </div>
          </div>
          <div style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
            <BackgroundPreview definition={draft.definition} activity={simulation} large />
            {draft.definition.effect === 'orb' ? (
              <Field label={uiText('components.simulate.state.45fdfc')}>
                <select
                  className="lk-select lk-control-compact"
                  value={simulation}
                  onChange={(event) => setSimulation(event.target.value as AppearanceBackgroundActivity)}
                >
                  {[
                    'idle',
                    'pending',
                    'thinking',
                    'responding',
                    'tool-running',
                    'tool-error',
                    'compacting',
                    'compaction-error',
                    'completed',
                    'error',
                    'cancelled',
                  ].map((state) => (
                    <option key={state} value={state}>
                      {state}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
            <div style={{ color: 'var(--lk-fg-3)', fontSize: 11.5, lineHeight: 1.45 }}>
              {uiText('console.the.preview.is.isolated.saving.does.not.change.the.cf0952')}
            </div>
          </div>
        </div>
      </CollapsibleCard>
    </div>
  );
}

function createDraft(): BackgroundRecord {
  return {
    id: '',
    name: uiText('components.my.background.e18efb'),
    description: uiText('components.local.background.created.in.console.d3e2b6'),
    definition: { ...EFFECT_DEFAULTS.dots, colors: [...EFFECT_DEFAULTS.dots.colors] },
    isBuiltin: false,
    isActive: false,
  };
}
function cloneRecord(item: BackgroundRecord): BackgroundRecord {
  return { ...item, definition: { ...item.definition, colors: [...item.definition.colors] } };
}

function FilterToolbar({ value, onChange, onCreate }: { value: Filter; onChange: (value: Filter) => void; onCreate: () => void }) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {(
        [
          ['all', uiText('chat.all.a4114a')],
          ['static', uiText('console.patterns.8694d7')],
          ['ambient', uiText('components.ambient.97e4d2')],
          ['reactive', uiText('components.reactive.cd334d')],
          ['custom', uiText('components.custom.dac7a0')],
        ] as const
      ).map(([id, label]) => (
        <Button key={id} size="sm" variant={value === id ? 'accent' : 'ghost'} onClick={() => onChange(id)}>
          {label}
        </Button>
      ))}
      <Button size="sm" variant="primary" leftIcon={<Icon name="Plus" size="sm" />} onClick={onCreate}>
        {uiText('console.new.887bef')}
      </Button>
    </div>
  );
}
function BackgroundPreview({
  definition,
  activity,
  large = false,
}: {
  definition: AppearanceBackgroundDefinition;
  activity: AppearanceBackgroundActivity;
  large?: boolean;
}) {
  return (
    <div
      style={{
        width: large ? '100%' : 54,
        height: large ? 240 : 42,
        borderRadius: 8,
        border: '1px solid var(--lk-border)',
        overflow: 'hidden',
        position: 'relative',
        background: 'var(--lk-bg-2)',
        flexShrink: 0,
      }}
    >
      <BackgroundCanvas definition={definition} activity={activity} />
    </div>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: 'grid', gap: 6, color: 'var(--lk-fg-3)', fontSize: 11.5, fontWeight: 600 }}>
      <span>{label}</span>
      {children}
    </div>
  );
}
function Range({
  label,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field label={`${label}: ${value}`}>
      <input aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </Field>
  );
}
const inputStyle: CSSProperties = {
  width: '100%',
  height: 32,
  boxSizing: 'border-box',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  padding: '0 8px',
};
function normalizeHex(value: string): string {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : '#8f46c7';
}

export async function migrateLegacyBackgrounds(
  backgrounds: BackgroundRecord[],
  save: (input: { name: string; description: string; definition: AppearanceBackgroundDefinition; preview: null }) => Promise<{ id: string }>,
  activate: (id: string) => Promise<unknown>,
): Promise<boolean> {
  try {
    if (localStorage.getItem(BACKGROUNDS_MIGRATION_KEY) === 'true') return false;
    const raw = localStorage.getItem(BACKGROUNDS_STORAGE_KEY);
    const activeLegacyId = localStorage.getItem(ACTIVE_BACKGROUND_STORAGE_KEY);
    const legacy = raw ? (JSON.parse(raw) as unknown) : [];
    const items = Array.isArray(legacy) ? legacy : [];
    const createdByLegacyId = new Map<string, string>();
    for (const value of items) {
      if (!value || typeof value !== 'object') continue;
      const item = value as Record<string, unknown>;
      if (typeof item.id !== 'string' || typeof item.name !== 'string' || !['dots', 'grid', 'lines', 'none'].includes(String(item.pattern))) continue;
      const existing = backgrounds.find((background) => background.name === item.name);
      if (existing) {
        createdByLegacyId.set(item.id, existing.id);
        continue;
      }
      const effect = String(item.pattern) as AppearanceBackgroundEffect;
      const base = EFFECT_DEFAULTS[effect];
      const definition = AppearanceBackgroundDefinitionSchema.parse({
        ...base,
        colors: typeof item.color === 'string' ? [item.color] : base.colors,
        opacity: typeof item.opacity === 'number' ? item.opacity : base.opacity,
        scale: typeof item.size === 'number' ? item.size : base.scale,
      });
      const saved = await save({
        name: item.name,
        description: uiText('console.imported.from.the.previous.background.editor.a07d38'),
        definition,
        preview: null,
      });
      createdByLegacyId.set(item.id, saved.id);
    }
    const builtinNames: Record<string, string> = {
      none: uiText('appearance.no.effect.4f5d26'),
      dots: uiText('components.subtle.dots.1ca83c'),
      grid: uiText('console.technical.grid.3fd3f7'),
      lines: uiText('components.lines.96ac96'),
    };
    const targetId = activeLegacyId
      ? (createdByLegacyId.get(activeLegacyId) ?? backgrounds.find((item) => item.name === builtinNames[activeLegacyId])?.id)
      : undefined;
    if (targetId) await activate(targetId);
    localStorage.setItem(BACKGROUNDS_MIGRATION_KEY, 'true');
    localStorage.removeItem(BACKGROUNDS_STORAGE_KEY);
    localStorage.removeItem(ACTIVE_BACKGROUND_STORAGE_KEY);
    return Boolean(raw || activeLegacyId);
  } catch {
    throw new Error(uiText('console.could.not.migrate.local.backgrounds.f5bafa'));
  }
}
