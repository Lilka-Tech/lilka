import { useId, useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { FileSystemIconGlyph } from '@/client/lilka/components/molecules/FileSystemIcon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';
import styles from './PromptAssist.module.css';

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
  kind: 'command' | 'file' | 'agent' | 'harness-model';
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
  badge?: string;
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

function iconForKind(kind: TriggerKind): IconName {
  if (kind === 'command') return 'Hash';
  if (kind === 'agent') return 'Agents';
  if (kind === 'harness-model') return 'Model';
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

const NOOP_TARGETS_QUERY = () => ({
  data: undefined as
    | undefined
    | Array<{
        ref: unknown;
        kind: 'agent' | 'harness-model' | 'model';
        mentionToken: string;
        harnessLabel: string;
        modelLabel: string;
        displayLabel: string;
        description?: string;
      }>,
});

export function usePromptAssist({ value, projectId, fileCandidates = [], limit = 8, nativeCommands = [] }: UsePromptAssistOptions): PromptAssistState {
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const trigger = getTrailingPromptTrigger(value);
  const useExecutionTargetsQuery = trpc.messageRouter?.queryExecutionTargets?.useQuery ?? NOOP_TARGETS_QUERY;
  const targetsQuery = useExecutionTargetsQuery({ projectId: projectId ?? null }, { enabled: trigger?.kind === 'file', staleTime: 30_000 });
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

    const rawQuery = trigger.query.trim().toLowerCase();
    const filteringModelScope = rawQuery.includes(':') || rawQuery.includes('>');
    const queryWords = rawQuery
      .replace(/[>:/-]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean);

    const targetMatches: PromptAssistOption[] = (targetsQuery.data ?? [])
      .filter((target) => {
        if (queryWords.length === 0) return target.kind === 'agent' || target.kind === 'harness-model';
        const haystack = `${target.mentionToken} ${target.harnessLabel} ${target.modelLabel} ${target.displayLabel} ${target.description ?? ''}`.toLowerCase();
        return queryWords.every((word) => haystack.includes(word));
      })
      .sort((a, b) => {
        if (filteringModelScope) {
          if (a.kind === 'harness-model' && b.kind !== 'harness-model') return -1;
          if (b.kind === 'harness-model' && a.kind !== 'harness-model') return 1;
        }
        return 0;
      })
      .slice(0, filteringModelScope ? optionLimit : Math.max(4, Math.ceil(optionLimit / 2)))
      .map((target) => ({
        kind: target.kind === 'agent' ? ('agent' as const) : ('harness-model' as const),
        label: target.kind === 'agent' ? target.harnessLabel : `${target.harnessLabel}:${target.modelLabel}`,
        description: target.mentionToken,
        replacement: `${target.mentionToken} `,
        badge: target.kind === 'agent' ? uiText('prompt.mention.agentBadge') : target.harnessLabel,
      }));

    const fileLimit = Math.max(2, optionLimit - Math.min(targetMatches.length, Math.floor(optionLimit / 2)));
    const fileMatches: PromptAssistOption[] = uniqFiles(fileCandidates)
      .filter((file) => scoreText(file.name, trigger.query) || scoreText(file.path, trigger.query))
      .slice(0, fileLimit)
      .map((file) => ({
        kind: 'file' as const,
        label: cleanText(file.name, uiText('components.unnamed.file.959d4a')),
        description: cleanText(file.path, uiText('components.path.unavailable.63f0cb')),
        replacement: formatPromptFileReplacement(file.path, file.isDirectory),
        isDirectory: file.isDirectory,
        icon: file.icon,
        resolvedIcon: file.resolvedIcon,
      }));

    const combined = [...targetMatches, ...fileMatches].slice(0, optionLimit);
    return combined.length > 0 ? combined : [noMatchesOption(trigger)];
  }, [commandsQuery.data, commandsQuery.isError, commandsQuery.isLoading, fileCandidates, nativeCommands, optionLimit, targetsQuery.data, trigger]);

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
    <div
      className={styles.panel}
      role="listbox"
      aria-label={uiText('components.prompt.suggestions.621a42')}
      aria-activedescendant={activeOptionId}
      tabIndex={-1}
    >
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
            className={styles.item}
            style={{
              background: isActive && !isDisabled ? 'var(--lk-accent-soft)' : 'transparent',
              color: isActive && !isDisabled ? 'var(--lk-accent)' : 'var(--lk-fg)',
              cursor: isDisabled ? 'default' : 'pointer',
            }}
          >
            {option.kind === 'file' ? (
              <FileSystemIconGlyph icon={option.icon} resolvedIcon={option.resolvedIcon} isDirectory={option.isDirectory ?? false} color="var(--lk-accent)" />
            ) : (
              <Icon name={iconForKind(option.kind)} size="sm" className={styles.accentIcon} />
            )}
            <span className={styles.optionBody}>
              <Text as="span" dir="auto" size={12} weight={600} className={styles.optionText}>
                {option.label}
              </Text>
              {option.description && (
                <span dir="auto" className={styles.optionDescription} style={{ color: isActive && !isDisabled ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }}>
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
