import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';

export type BackgroundPattern = 'none' | 'dots' | 'grid' | 'lines';
export type BackgroundPreset = { id: string; name: string; pattern: BackgroundPattern; color: string; opacity: number; size: number };

export const BACKGROUNDS_STORAGE_KEY = 'lilka:background-presets';
export const ACTIVE_BACKGROUND_STORAGE_KEY = 'lilka:active-background';

const defaults: BackgroundPreset[] = [
  { id: 'none', name: 'Sem textura', pattern: 'none', color: '#8f46c7', opacity: 0, size: 18 },
  { id: 'dots', name: 'Pontos sutis', pattern: 'dots', color: '#8f46c7', opacity: 0.16, size: 18 },
  { id: 'grid', name: 'Grade técnica', pattern: 'grid', color: '#8f46c7', opacity: 0.11, size: 24 },
  { id: 'lines', name: 'Linhas', pattern: 'lines', color: '#8f46c7', opacity: 0.12, size: 20 },
];

export function readBackgroundPresets(): BackgroundPreset[] {
  try {
    const saved = JSON.parse(localStorage.getItem(BACKGROUNDS_STORAGE_KEY) ?? '[]');
    return Array.isArray(saved)
      ? [...defaults, ...saved.filter((item): item is BackgroundPreset => item && typeof item.id === 'string' && typeof item.name === 'string')]
      : defaults;
  } catch {
    return defaults;
  }
}

export function readActiveBackground(): BackgroundPreset {
  const presets = readBackgroundPresets();
  try {
    return presets.find((item) => item.id === localStorage.getItem(ACTIVE_BACKGROUND_STORAGE_KEY)) ?? presets[0];
  } catch {
    return presets[0];
  }
}

function patternImage(item: BackgroundPreset): string | undefined {
  const color = `color-mix(in oklab, ${item.color} ${Math.round(item.opacity * 100)}%, transparent)`;
  if (item.pattern === 'dots') return `radial-gradient(circle at 1px 1px, ${color} 1px, transparent 0)`;
  if (item.pattern === 'grid') return `linear-gradient(${color} 1px, transparent 1px), linear-gradient(90deg, ${color} 1px, transparent 1px)`;
  if (item.pattern === 'lines') return `linear-gradient(${color} 1px, transparent 1px)`;
  return undefined;
}

const previewSwatchStyle = (item: BackgroundPreset): CSSProperties => ({
  width: 34,
  height: 26,
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  overflow: 'hidden',
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  backgroundImage: patternImage(item),
  backgroundSize: `${item.size}px ${item.size}px`,
});

function presetToGridItem(item: BackgroundPreset, activeId: string, onSelect: (id: string) => void): ConsoleCatalogGridItem {
  const active = item.id === activeId;
  return {
    id: item.id,
    name: item.name,
    meta: item.pattern === 'none' ? 'Sem textura' : item.pattern,
    iconNode: <div style={previewSwatchStyle(item)} aria-hidden="true" />,
    badges: active ? <Chip tone="ok">ativo</Chip> : undefined,
    footer: (
      <Button size="sm" variant={active ? 'default' : 'primary'} disabled={active} onClick={() => onSelect(item.id)}>
        {active ? 'Selecionado' : 'Aplicar'}
      </Button>
    ),
  };
}

export function BackgroundManager() {
  const [presets, setPresets] = useState(readBackgroundPresets);
  const [activeId, setActiveId] = useState(() => readActiveBackground().id);
  const [draft, setDraft] = useState<BackgroundPreset>({ id: '', name: '', pattern: 'dots', color: '#8f46c7', opacity: 0.14, size: 18 });

  function select(id: string) {
    localStorage.setItem(ACTIVE_BACKGROUND_STORAGE_KEY, id);
    setActiveId(id);
  }

  const gridItems = useMemo(() => presets.map((item) => presetToGridItem(item, activeId, select)), [presets, activeId]);

  const save = () => {
    if (!draft.name.trim()) return;
    const item = { ...draft, id: draft.id || crypto.randomUUID(), name: draft.name.trim() };
    const custom = presets.filter((entry) => !defaults.some((base) => base.id === entry.id));
    const next = [...defaults, ...custom.filter((entry) => entry.id !== item.id), item];
    localStorage.setItem(BACKGROUNDS_STORAGE_KEY, JSON.stringify(next.filter((entry) => !defaults.some((base) => base.id === entry.id))));
    setPresets(next);
    setDraft({ id: '', name: '', pattern: 'dots', color: '#8f46c7', opacity: 0.14, size: 18 });
    select(item.id);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <ConsoleCatalogGrid items={gridItems} searchPlaceholder="Buscar backgrounds..." ariaLabel="Backgrounds disponíveis" />

      <div style={{ display: 'grid', gap: 12, alignContent: 'start', borderTop: '1px solid var(--lk-border)', paddingTop: 16 }}>
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Crie e organize fundos simples. A prévia fica disponível nesta tela de aparência.</div>
        <label>
          Nome
          <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} style={input} placeholder="Meu fundo" />
        </label>
        <label>
          Padrão
          <select value={draft.pattern} onChange={(e) => setDraft({ ...draft, pattern: e.target.value as BackgroundPattern })} style={input}>
            <option value="dots">Pontos</option>
            <option value="grid">Grade</option>
            <option value="lines">Linhas</option>
            <option value="none">Sem textura</option>
          </select>
        </label>
        <label>
          Cor
          <input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} style={{ ...input, padding: 2 }} />
        </label>
        <label>
          Opacidade
          <input type="range" min="0" max="0.5" step="0.02" value={draft.opacity} onChange={(e) => setDraft({ ...draft, opacity: Number(e.target.value) })} />
        </label>
        <label>
          Espaçamento
          <input type="range" min="8" max="48" value={draft.size} onChange={(e) => setDraft({ ...draft, size: Number(e.target.value) })} />
        </label>
        <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={save} disabled={!draft.name.trim()}>
          Salvar background
        </Button>
      </div>
    </div>
  );
}

const input = {
  width: '100%',
  height: 32,
  marginTop: 5,
  boxSizing: 'border-box' as const,
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  padding: '0 8px',
};
