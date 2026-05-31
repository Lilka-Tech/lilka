import { type CSSProperties, useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { FileSystemIconGlyph } from '@/client/lilka/components/molecules/FileSystemIcon';
import { trpc } from '@/client/lilka/service';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

type PromptCommand = { name: string; description?: string };
type PromptSkill = { name: string; description?: string };

export interface PromptFileCandidate {
  path: string;
  name: string;
  isDirectory?: boolean;
  icon?: IconName;
  resolvedIcon?: ResolvedIcon;
}

export interface PromptAssistOption {
  kind: 'command' | 'skill' | 'file';
  label: string;
  description?: string;
  replacement: string;
  isDirectory?: boolean;
  icon?: IconName;
  resolvedIcon?: ResolvedIcon;
}

export interface PromptAssistState {
  isOpen: boolean;
  options: PromptAssistOption[];
  apply: (option: PromptAssistOption) => string;
}

export interface UsePromptAssistOptions {
  value: string;
  fileCandidates?: PromptFileCandidate[];
  limit?: number;
}

type TriggerKind = PromptAssistOption['kind'];

interface PromptTrigger {
  kind: TriggerKind;
  start: number;
  end: number;
  query: string;
}

const panelStyle: CSSProperties = {
  position: 'absolute',
  left: 0,
  right: 0,
  bottom: 'calc(100% + 6px)',
  zIndex: 50,
  border: '1px solid var(--lk-border-strong)',
  background: 'var(--lk-panel)',
  borderRadius: 8,
  boxShadow: 'var(--lk-sh-3)',
  overflow: 'hidden',
};

const itemStyle: CSSProperties = {
  width: '100%',
  minHeight: 40,
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '7px 10px',
  border: 0,
  background: 'transparent',
  color: 'var(--lk-fg)',
  textAlign: 'left',
  fontFamily: 'inherit',
  cursor: 'pointer',
};

function iconForKind(kind: TriggerKind): IconName {
  if (kind === 'command') return 'Hash';
  if (kind === 'skill') return 'Sparkles';
  return 'File';
}

function getTrailingTrigger(value: string): PromptTrigger | null {
  const command = /(^|\s)\/([^/\s]*)$/.exec(value);
  const skill = /(^|\s)\/\/([^\s/]*)$/.exec(value);
  const file = /(^|\s)@([^\s]*)$/.exec(value);
  const match = skill ?? command ?? file;
  if (!match || match.index === undefined) return null;
  const prefixLength = match[1]?.length ?? 0;
  const token = match[0].slice(prefixLength);
  const start = match.index + prefixLength;
  const query = match[2] ?? '';
  if (token.startsWith('//')) return { kind: 'skill', start, end: value.length, query };
  if (token.startsWith('/')) return { kind: 'command', start, end: value.length, query };
  if (token.startsWith('@')) return { kind: 'file', start, end: value.length, query };
  return null;
}

function scoreText(label: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return label.toLowerCase().includes(q);
}

function uniqFiles(files: PromptFileCandidate[]): PromptFileCandidate[] {
  const seen = new Set<string>();
  const result: PromptFileCandidate[] = [];
  for (const file of files) {
    if (!file.path || seen.has(file.path)) continue;
    seen.add(file.path);
    result.push(file);
  }
  return result;
}

function formatFileReplacement(path: string): string {
  if (!/\s/.test(path)) return `@${path} `;
  return `@"${path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}" `;
}

export function usePromptAssist({ value, fileCandidates = [], limit = 8 }: UsePromptAssistOptions): PromptAssistState {
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery(undefined, { staleTime: 30_000 });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery(undefined, { staleTime: 30_000 });
  const trigger = getTrailingTrigger(value);

  const options = useMemo<PromptAssistOption[]>(() => {
    if (!trigger) return [];
    if (trigger.kind === 'command') {
      return ((commandsQuery.data ?? []) as PromptCommand[])
        .filter((command) => scoreText(command.name, trigger.query))
        .slice(0, limit)
        .map((command) => ({
          kind: 'command' as const,
          label: command.name,
          description: command.description,
          replacement: `/${command.name} `,
        }));
    }
    if (trigger.kind === 'skill') {
      return ((skillsQuery.data ?? []) as PromptSkill[])
        .filter((skill) => scoreText(skill.name, trigger.query))
        .slice(0, limit)
        .map((skill) => ({
          kind: 'skill' as const,
          label: skill.name,
          description: skill.description,
          replacement: `//${skill.name} `,
        }));
    }
    return uniqFiles(fileCandidates)
      .filter((file) => scoreText(file.name, trigger.query) || scoreText(file.path, trigger.query))
      .slice(0, limit)
      .map((file) => ({
        kind: 'file' as const,
        label: file.name,
        description: file.path,
        replacement: formatFileReplacement(file.path),
        isDirectory: file.isDirectory,
        icon: file.icon,
        resolvedIcon: file.resolvedIcon,
      }));
  }, [commandsQuery.data, fileCandidates, limit, skillsQuery.data, trigger]);

  return {
    isOpen: Boolean(trigger && options.length > 0),
    options,
    apply: (option) => {
      if (!trigger) return value;
      return `${value.slice(0, trigger.start)}${option.replacement}${value.slice(trigger.end)}`;
    },
  };
}

export function PromptAssistPanel({
  options,
  activeIndex,
  onSelect,
}: {
  options: PromptAssistOption[];
  activeIndex: number;
  onSelect: (option: PromptAssistOption) => void;
}) {
  if (options.length === 0) return null;
  return (
    <div style={panelStyle} role="listbox" aria-label="Sugestões do prompt">
      {options.map((option, index) => (
        <button
          type="button"
          key={`${option.kind}-${option.replacement}`}
          role="option"
          aria-selected={index === activeIndex}
          onMouseDown={(event) => {
            event.preventDefault();
            onSelect(option);
          }}
          style={{
            ...itemStyle,
            background: index === activeIndex ? 'var(--lk-accent-soft)' : 'transparent',
          }}
        >
          {option.kind === 'file' ? (
            <FileSystemIconGlyph
              icon={option.icon}
              resolvedIcon={option.resolvedIcon}
              isDirectory={option.isDirectory ?? false}
              style={{ color: 'var(--lk-accent)' }}
            />
          ) : (
            <Icon name={iconForKind(option.kind)} size="sm" style={{ color: 'var(--lk-accent)', flexShrink: 0 }} />
          )}
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <span style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{option.label}</span>
            {option.description && (
              <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {option.description}
              </span>
            )}
          </span>
        </button>
      ))}
    </div>
  );
}
