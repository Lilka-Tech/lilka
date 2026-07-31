import { type CSSProperties, useId, useMemo } from 'react';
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
  disabled?: boolean;
  status?: 'empty' | 'error' | 'loading';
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
  projectId?: string | null;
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
  maxHeight: 280,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
};

const itemStyle: CSSProperties = {
  width: '100%',
  minHeight: 44,
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 10px',
  border: 0,
  background: 'transparent',
  color: 'var(--lk-fg)',
  textAlign: 'left',
  fontFamily: 'inherit',
  cursor: 'pointer',
  minWidth: 0,
};

const optionTextStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  overflowWrap: 'anywhere',
};

const optionDescriptionStyle: CSSProperties = {
  fontSize: 10.5,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  overflowWrap: 'anywhere',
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

function cleanText(value: string | undefined, fallback: string): string {
  const cleanValue = value?.trim();
  return cleanValue || fallback;
}

function normalizeLimit(limit: number): number {
  if (!Number.isFinite(limit)) return 8;
  return Math.min(24, Math.max(1, Math.floor(limit)));
}

function stateOption(kind: TriggerKind, status: NonNullable<PromptAssistOption['status']>, label: string, description?: string): PromptAssistOption {
  return {
    kind,
    label,
    description,
    replacement: '',
    disabled: true,
    status,
  };
}

function noMatchesOption(trigger: PromptTrigger): PromptAssistOption {
  const query = trigger.query.trim();
  if (trigger.kind === 'command') {
    return stateOption('command', 'empty', query ? `Nenhum comando para /${query}` : 'Nenhum comando disponível', 'Tente outro nome de comando.');
  }
  if (trigger.kind === 'skill') {
    return stateOption('skill', 'empty', query ? `Nenhuma skill para //${query}` : 'Nenhuma skill disponível', 'Tente outro nome de skill.');
  }
  return stateOption('file', 'empty', query ? `Nenhum arquivo para @${query}` : 'Nenhum arquivo disponível', 'Tente outro nome ou caminho.');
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

export function usePromptAssist({ value, projectId, fileCandidates = [], limit = 8 }: UsePromptAssistOptions): PromptAssistState {
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery(undefined, { staleTime: 30_000 });
  const trigger = getTrailingTrigger(value);
  const optionLimit = normalizeLimit(limit);

  const options = useMemo<PromptAssistOption[]>(() => {
    if (!trigger) return [];
    if (trigger.kind === 'command') {
      if (commandsQuery.isError) {
        return [stateOption('command', 'error', 'Não foi possível carregar comandos', 'Verifique a conexão e tente novamente.')];
      }
      if (commandsQuery.isLoading && !commandsQuery.data) {
        return [stateOption('command', 'loading', 'Carregando comandos', 'A lista aparecerá aqui em instantes.')];
      }
      const matches = ((commandsQuery.data ?? []) as PromptCommand[])
        .filter((command) => command.name?.trim())
        .filter((command) => scoreText(command.name, trigger.query))
        .slice(0, optionLimit)
        .map((command) => ({
          kind: 'command' as const,
          label: cleanText(command.name, 'Comando sem nome'),
          description: command.description?.trim() || undefined,
          replacement: `/${command.name} `,
        }));
      return matches.length > 0 ? matches : [noMatchesOption(trigger)];
    }
    if (trigger.kind === 'skill') {
      if (skillsQuery.isError) {
        return [stateOption('skill', 'error', 'Não foi possível carregar skills', 'Verifique a conexão e tente novamente.')];
      }
      if (skillsQuery.isLoading && !skillsQuery.data) {
        return [stateOption('skill', 'loading', 'Carregando skills', 'A lista aparecerá aqui em instantes.')];
      }
      const matches = ((skillsQuery.data ?? []) as PromptSkill[])
        .filter((skill) => skill.name?.trim())
        .filter((skill) => scoreText(skill.name, trigger.query))
        .slice(0, optionLimit)
        .map((skill) => ({
          kind: 'skill' as const,
          label: cleanText(skill.name, 'Skill sem nome'),
          description: skill.description?.trim() || undefined,
          replacement: `//${skill.name} `,
        }));
      return matches.length > 0 ? matches : [noMatchesOption(trigger)];
    }
    const matches = uniqFiles(fileCandidates)
      .filter((file) => scoreText(file.name, trigger.query) || scoreText(file.path, trigger.query))
      .slice(0, optionLimit)
      .map((file) => ({
        kind: 'file' as const,
        label: cleanText(file.name, 'Arquivo sem nome'),
        description: cleanText(file.path, 'Caminho indisponível'),
        replacement: formatFileReplacement(file.path),
        isDirectory: file.isDirectory,
        icon: file.icon,
        resolvedIcon: file.resolvedIcon,
      }));
    return matches.length > 0 ? matches : [noMatchesOption(trigger)];
  }, [
    commandsQuery.data,
    commandsQuery.isError,
    commandsQuery.isLoading,
    fileCandidates,
    optionLimit,
    skillsQuery.data,
    skillsQuery.isError,
    skillsQuery.isLoading,
    trigger,
  ]);

  return {
    isOpen: Boolean(trigger && options.length > 0),
    options,
    apply: (option) => {
      if (!trigger || option.disabled) return value;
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
  const reactId = useId();
  const optionIdPrefix = `prompt-assist-${reactId.replace(/:/g, '')}`;
  const activeOptionId = activeIndex >= 0 && activeIndex < options.length ? `${optionIdPrefix}-${activeIndex}` : undefined;
  if (options.length === 0) return null;
  return (
    <div style={panelStyle} role="listbox" aria-label="Sugestões do prompt" aria-activedescendant={activeOptionId} tabIndex={-1}>
      {options.map((option, index) => {
        const description = option.description ? `, ${option.description}` : '';
        const isActive = index === activeIndex;
        const isDisabled = option.disabled === true;
        return (
          <button
            type="button"
            key={`${option.kind}-${option.replacement}`}
            id={`${optionIdPrefix}-${index}`}
            role="option"
            aria-selected={isActive}
            aria-disabled={isDisabled || undefined}
            aria-label={`${option.label}${description}`}
            title={`${option.label}${description}`}
            onMouseDown={(event) => {
              event.preventDefault();
              if (isDisabled) return;
              onSelect(option);
            }}
            style={{
              ...itemStyle,
              background: isActive && !isDisabled ? 'var(--lk-accent-soft)' : 'transparent',
              color: isActive && !isDisabled ? 'var(--lk-accent)' : 'var(--lk-fg)',
              cursor: isDisabled ? 'default' : 'pointer',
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
              <span dir="auto" style={optionTextStyle}>
                {option.label}
              </span>
              {option.description && (
                <span
                  dir="auto"
                  style={{
                    ...optionDescriptionStyle,
                    color: isActive && !isDisabled ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                  }}
                >
                  {option.description}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
