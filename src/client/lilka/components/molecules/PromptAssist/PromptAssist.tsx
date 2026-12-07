import { type CSSProperties, useId, useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { FileSystemIconGlyph } from '@/client/lilka/components/molecules/FileSystemIcon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

type PromptCommand = { id: string; name: string; description?: string };

const BUILTIN_COMMANDS: Array<{ name: string; description: string }> = [{ name: 'goal', description: uiText('goal.command.description') }];

export interface PromptFileCandidate {
  path: string;
  name: string;
  isDirectory?: boolean;
  icon?: IconName;
  resolvedIcon?: ResolvedIcon;
}

export interface PromptAssistOption {
  kind: 'command' | 'file';
  label: string;
  description?: string;
  replacement: string;
  disabled?: boolean;
  status?: 'empty' | 'error' | 'loading';
  isDirectory?: boolean;
  icon?: IconName;
  resolvedIcon?: ResolvedIcon;
  commandId?: string;
  commandOrigin?: 'harness' | 'acp-native' | 'builtin';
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
  nativeCommands?: Array<{ name: string; description?: string | null; inputHint?: string | null }>;
}

type TriggerKind = PromptAssistOption['kind'];

export interface PromptTrigger {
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
  zIndex: 'var(--lk-z-dropdown)',
  border: '1px solid var(--lk-border-strong)',
  background: 'var(--lk-panel-solid)',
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
  return 'File';
}

export function getTrailingPromptTrigger(value: string): PromptTrigger | null {
  // Harness and ACP commands are leading directives. Do not suggest a command
  // in a position the server intentionally treats as ordinary text.
  const command = /^\s*\/([^/\s]*)$/.exec(value);
  const file = /(^|\s)@([^\s]*)$/.exec(value);
  const match = command ?? file;
  if (!match || match.index === undefined) return null;
  const prefixLength = command ? match[0].indexOf('/') : (match[1]?.length ?? 0);
  const token = match[0].slice(prefixLength);
  const start = match.index + prefixLength;
  const query = command ? (match[1] ?? '') : (match[2] ?? '');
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
    return stateOption(
      'command',
      'empty',
      query ? uiText('components.no.commands.for.ca53f9', { value0: query }) : uiText('components.no.commands.available.328f38'),
      uiText('components.try.another.command.name.b77e45'),
    );
  }
  return stateOption(
    'file',
    'empty',
    query ? uiText('components.no.files.for.f15d36', { value0: query }) : uiText('components.no.files.available.30b212'),
    uiText('components.try.another.name.or.path.75ee10'),
  );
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

export function formatPromptFileReplacement(path: string, isDirectory = false): string {
  if (isDirectory) return `@${path.replace(/\/$/, '')}/`;
  if (!/\s/.test(path)) return `@${path} `;
  return `@"${path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}" `;
}

export function usePromptAssist({ value, projectId, fileCandidates = [], limit = 8, nativeCommands = [] }: UsePromptAssistOptions): PromptAssistState {
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const trigger = getTrailingPromptTrigger(value);
  const optionLimit = normalizeLimit(limit);

  const options = useMemo<PromptAssistOption[]>(() => {
    if (!trigger) return [];
    if (trigger.kind === 'command') {
      if (commandsQuery.isError) {
        return [
          stateOption('command', 'error', uiText('components.could.not.load.commands.22f803'), uiText('components.check.your.connection.and.try.again.9bcc75')),
        ];
      }
      if (commandsQuery.isLoading && !commandsQuery.data) {
        return [stateOption('command', 'loading', uiText('components.loading.commands.9b58ac'), uiText('components.the.list.will.appear.here.shortly.5de507'))];
      }
      const harnessCommands = (commandsQuery.data ?? []) as PromptCommand[];
      const commands = [
        ...BUILTIN_COMMANDS.map((command) => ({ ...command, origin: 'builtin' as const })),
        ...harnessCommands.map((command) => ({ ...command, origin: 'harness' as const })),
        ...nativeCommands.map((command) => ({
          name: command.name,
          description: [command.description, command.inputHint].filter(Boolean).join(' · '),
          origin: 'acp-native' as const,
        })),
      ];
      const matches = commands
        .filter((command) => command.name?.trim())
        .filter((command) => scoreText(command.name, trigger.query))
        .slice(0, optionLimit)
        .map((command) => ({
          kind: 'command' as const,
          label: cleanText(command.name, uiText('components.unnamed.command.4cbd3f')),
          description: `${
            command.origin === 'harness'
              ? uiText('components.harness.project.e26ade')
              : command.origin === 'acp-native'
                ? uiText('components.acp.session.0e11d1')
                : uiText('goal.command.builtin')
          }${command.description?.trim() ? ` · ${command.description.trim()}` : ''}`,
          replacement: `/${command.name} `,
          commandId: 'id' in command ? command.id : undefined,
          commandOrigin: command.origin,
        }));
      return matches.length > 0 ? matches : [noMatchesOption(trigger)];
    }
    const matches = uniqFiles(fileCandidates)
      .filter((file) => scoreText(file.name, trigger.query) || scoreText(file.path, trigger.query))
      .slice(0, optionLimit)
      .map((file) => ({
        kind: 'file' as const,
        label: cleanText(file.name, uiText('components.unnamed.file.959d4a')),
        description: cleanText(file.path, uiText('components.path.unavailable.63f0cb')),
        replacement: formatPromptFileReplacement(file.path, file.isDirectory),
        isDirectory: file.isDirectory,
        icon: file.icon,
        resolvedIcon: file.resolvedIcon,
      }));
    return matches.length > 0 ? matches : [noMatchesOption(trigger)];
  }, [commandsQuery.data, commandsQuery.isError, commandsQuery.isLoading, fileCandidates, nativeCommands, optionLimit, trigger]);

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
    <div style={panelStyle} role="listbox" aria-label={uiText('components.prompt.suggestions.621a42')} aria-activedescendant={activeOptionId} tabIndex={-1}>
      {options.map((option, index) => {
        const description = option.description ? `, ${option.description}` : '';
        const isActive = index === activeIndex;
        const isDisabled = option.disabled === true;
        return (
          <button
            type="button"
            key={`${option.kind}:${option.commandOrigin ?? 'file'}:${option.commandId ?? option.replacement}`}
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
              <Text as="span" dir="auto" size={12} weight={600} style={optionTextStyle}>
                {option.label}
              </Text>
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
