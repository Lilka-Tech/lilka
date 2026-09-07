import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card, CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { BackgroundCanvas } from '@/client/lilka/features/appearance/backgrounds/BackgroundCanvas';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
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
  none: 'Sem efeito',
  dots: 'Pontos',
  grid: 'Grade',
  lines: 'Linhas',
  noise: 'Noise',
  'gradient-flow': 'Gradiente fluido',
  aurora: 'Aurora',
  particles: 'Partículas',
  orb: 'Esfera viva',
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
    if (dirty && !window.confirm('Descartar as alterações não salvas?')) return;
    const next = cloneRecord(item);
    setEditingId(item.id);
    setDraft(next);
    setBaseline(JSON.stringify(next));
    setMessage(null);
    setError(null);
  };
  const newBackground = (source?: BackgroundRecord) => {
    if (dirty && !window.confirm('Descartar as alterações não salvas?')) return;
    const next = source ? { ...cloneRecord(source), id: '', name: `${source.name} — cópia`, isBuiltin: false, isActive: false } : createDraft();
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
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Configuração inválida.');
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
      setMessage(`Background "${saved.name}" salvo. Use Aplicar para ativá-lo.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao salvar background.');
    }
  };
  const apply = async (item: BackgroundRecord) => {
    setError(null);
    try {
      await activateMutation.mutateAsync({ id: item.id });
      await refresh();
      setMessage(`Background "${item.name}" aplicado.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao aplicar background.');
    }
  };
  const remove = async (item: BackgroundRecord) => {
    if (!window.confirm(`Remover o background "${item.name}"?`)) return;
    setError(null);
    try {
      await deleteMutation.mutateAsync({ id: item.id });
      if (editingId === item.id) newBackground();
      await refresh();
      setMessage(`Background "${item.name}" removido.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao remover background.');
    }
  };

  const gridItems: ConsoleCatalogGridItem[] = filtered.map((item) => ({
    id: item.id,
    name: item.name,
    description: item.description,
    meta: `${EFFECT_LABELS[item.definition.effect]} · ${item.isBuiltin ? 'nativo' : 'customizado'}`,
    searchableText: `${item.definition.kind} ${item.definition.effect}`,
    iconNode: <BackgroundPreview definition={item.definition} activity="thinking" />,
    badges: activeId === item.id ? <Chip tone="ok">ativo</Chip> : item.isBuiltin ? <Chip>nativo</Chip> : <Chip>custom</Chip>,
    footer: (
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <Button size="sm" variant="ghost" onClick={() => newBackground(item)} disabled={busy}>
          Duplicar
        </Button>
        {!item.isBuiltin ? (
          <Button size="sm" variant="ghost" onClick={() => selectForEdit(item)} disabled={busy}>
            Editar
          </Button>
        ) : null}
        {!item.isBuiltin && activeId !== item.id ? (
          <Button size="sm" variant="ghost" onClick={() => void remove(item)} disabled={busy}>
            Remover
          </Button>
        ) : null}
        <Button size="sm" variant={activeId === item.id ? 'default' : 'primary'} disabled={busy || activeId === item.id} onClick={() => void apply(item)}>
          {activeId === item.id ? 'Selecionado' : 'Aplicar'}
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
      <Card title="Backgrounds disponíveis" subtitle={`${backgrounds.length} itens instalados`} right={<Chip>{backgrounds.length}</Chip>} pad>
        <ConsoleCatalogGrid
          items={gridItems}
          isLoading={backgroundsQuery.isLoading}
          errorMessage={backgroundsQuery.error?.message ?? activeQuery.error?.message ?? null}
          searchPlaceholder="Buscar backgrounds..."
          ariaLabel="Backgrounds disponíveis"
          toolbar={<FilterToolbar value={filter} onChange={setFilter} onCreate={() => newBackground()} />}
        />
      </Card>
      <CollapsibleCard title={editingId ? `Editar ${draft.name}` : 'Criar background'} subtitle={dirty ? 'Alterações não salvas' : 'Preset ajustável'} pad>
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
            <Field label="Nome">
              <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} style={inputStyle} />
            </Field>
            <Field label="Efeito">
              <select value={draft.definition.effect} onChange={(event) => changeEffect(event.target.value as AppearanceBackgroundEffect)} style={inputStyle}>
                {Object.entries(EFFECT_LABELS)
                  .filter(([effect]) => effect !== 'none')
                  .map(([effect, label]) => (
                    <option key={effect} value={effect}>
                      {label}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Cores">
              <div style={{ display: 'flex', gap: 8 }}>
                {draft.definition.colors.slice(0, 3).map((color, index) => (
                  <input
                    // biome-ignore lint/suspicious/noArrayIndexKey: color controls are fixed positional slots.
                    key={`${index}-${color}`}
                    aria-label={`Cor ${index + 1}`}
                    type="color"
                    value={normalizeHex(color)}
                    onChange={(event) => updateColor(index, event.target.value)}
                    style={{ ...inputStyle, width: 48, padding: 2 }}
                  />
                ))}
              </div>
            </Field>
            <Range label="Opacidade" min={0} max={1} step={0.01} value={draft.definition.opacity} onChange={(opacity) => updateDefinition({ opacity })} />
            <Range label="Escala" min={8} max={128} step={1} value={draft.definition.scale} onChange={(scale) => updateDefinition({ scale })} />
            {draft.definition.kind !== 'static' ? (
              <Range label="Velocidade" min={0} max={2} step={0.05} value={draft.definition.speed} onChange={(speed) => updateDefinition({ speed })} />
            ) : null}
            {draft.definition.renderer === 'canvas2d' ? (
              <Range
                label="Intensidade"
                min={0}
                max={1}
                step={0.01}
                value={draft.definition.intensity}
                onChange={(intensity) => updateDefinition({ intensity })}
              />
            ) : null}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button size="sm" variant="ghost" disabled={!dirty || busy} onClick={() => setDraft(JSON.parse(baseline) as BackgroundRecord)}>
                Resetar
              </Button>
              <Button
                size="sm"
                variant="primary"
                leftIcon={<Icon name="Check" size="sm" />}
                disabled={!draft.name.trim() || !dirty || busy}
                onClick={() => void save()}
              >
                Salvar
              </Button>
            </div>
          </div>
          <div style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
            <BackgroundPreview definition={draft.definition} activity={simulation} large />
            {draft.definition.effect === 'orb' ? (
              <Field label="Simular estado">
                <select value={simulation} onChange={(event) => setSimulation(event.target.value as AppearanceBackgroundActivity)} style={inputStyle}>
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
              A prévia é isolada. Salvar não altera o workspace; use Aplicar no catálogo.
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
    name: 'Meu background',
    description: 'Background local criado no Console.',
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
          ['all', 'Todos'],
          ['static', 'Padrões'],
          ['ambient', 'Ambientes'],
          ['reactive', 'Reativos'],
          ['custom', 'Customizados'],
        ] as const
      ).map(([id, label]) => (
        <Button key={id} size="sm" variant={value === id ? 'accent' : 'ghost'} onClick={() => onChange(id)}>
          {label}
        </Button>
      ))}
      <Button size="sm" variant="primary" leftIcon={<Icon name="Plus" size="sm" />} onClick={onCreate}>
        Novo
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
      const saved = await save({ name: item.name, description: 'Importado do editor de backgrounds anterior.', definition, preview: null });
      createdByLegacyId.set(item.id, saved.id);
    }
    const builtinNames: Record<string, string> = { none: 'Sem efeito', dots: 'Pontos sutis', grid: 'Grade técnica', lines: 'Linhas' };
    const targetId = activeLegacyId
      ? (createdByLegacyId.get(activeLegacyId) ?? backgrounds.find((item) => item.name === builtinNames[activeLegacyId])?.id)
      : undefined;
    if (targetId) await activate(targetId);
    localStorage.setItem(BACKGROUNDS_MIGRATION_KEY, 'true');
    localStorage.removeItem(BACKGROUNDS_STORAGE_KEY);
    localStorage.removeItem(ACTIVE_BACKGROUND_STORAGE_KEY);
    return Boolean(raw || activeLegacyId);
  } catch {
    throw new Error('Falha ao migrar os backgrounds locais');
  }
}
