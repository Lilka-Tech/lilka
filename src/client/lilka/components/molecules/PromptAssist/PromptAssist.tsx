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
  kind: 'command' | 'file' | 'agent' | 'harness-model' | 'line' | 'chat' | 'task' | 'category';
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
  nativeCommands?: Array<{
    name: string;
    description?: string | null;
    inputHint?: string | null;
  }>;
}

type TriggerKind = PromptAssistOption['kind'];
type MentionCategory = 'file' | 'agent' | 'line' | 'chat' | 'task';

export interface PromptTrigger {
  kind: TriggerKind;
  start: number;
  end: number;
  query: string;
}

function iconForKind(kind: TriggerKind, customIcon?: IconName): IconName {
  if (customIcon) return customIcon;
  if (kind === 'command') return 'Hash';
  if (kind === 'agent') return 'Agents';
  if (kind === 'harness-model') return 'Model';
  if (kind === 'line') return 'Agency';
  if (kind === 'chat') return 'Chat';
  if (kind === 'task') return 'Flag';
  if (kind === 'category') return 'Sparkles';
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

function parseMentionNamespace(query: string): {
  category: MentionCategory;
  filter: string;
  explicitModelScope: boolean;
} | null {
  const trimmed = query.trim();
  const match = /^(file|agent|line|chat|task)(?:[:/](.*))?$/i.exec(trimmed);
  if (!match?.[1]) return null;
  const category = match[1].toLowerCase() as MentionCategory;
  const hasSeparator = trimmed.length > category.length;
  const filter = hasSeparator ? (match[2] ?? '') : '';
  const explicitModelScope = category === 'agent' && (filter.includes(':') || filter.includes('>'));
  return { category, filter, explicitModelScope };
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

function formatNamespacedFileReplacement(path: string, isDirectory = false): string {
  if (isDirectory) return `@file:${path.replace(/\/$/, '')}/`;
  if (!/\s/.test(path)) return `@file:${path} `;
  return `@file:"${path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}" `;
}

function shortId(id: string): string {
  return id.slice(0, 8);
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

const NOOP_LINES_QUERY = () => ({
  data: undefined as undefined | Array<{ id: string; name: string; description?: string | null }>,
});

const NOOP_CONVERSATIONS_QUERY = () => ({
  data: undefined as
    | undefined
    | Array<{
        id: string;
        title: string;
        kind?: string;
        targetName?: string | null;
      }>,
});

const NOOP_TASKS_QUERY = () => ({
  data: undefined as undefined | Array<{ id: string; input?: string | null; status?: string | null }>,
});

const MENTION_CATEGORIES: Array<{
  key: MentionCategory;
  icon: IconName;
  labelKey:
    | 'prompt.mention.category.file'
    | 'prompt.mention.category.agent'
    | 'prompt.mention.category.line'
    | 'prompt.mention.category.chat'
    | 'prompt.mention.category.task';
  token: string;
  replacement: string;
}> = [
  {
    key: 'file',
    icon: 'File',
    labelKey: 'prompt.mention.category.file',
    token: '@file',
    replacement: '@file:',
  },
  {
    key: 'agent',
    icon: 'Agents',
    labelKey: 'prompt.mention.category.agent',
    token: '@agent',
    replacement: '@agent:',
  },
  {
    key: 'line',
    icon: 'Agency',
    labelKey: 'prompt.mention.category.line',
    token: '@line',
    replacement: '@line:',
  },
  {
    key: 'chat',
    icon: 'Chat',
    labelKey: 'prompt.mention.category.chat',
    token: '@chat',
    replacement: '@chat:',
  },
  {
    key: 'task',
    icon: 'Flag',
    labelKey: 'prompt.mention.category.task',
    token: '@task',
    replacement: '@task:',
  },
];

export function usePromptAssist({ value, projectId, fileCandidates = [], limit = 8, nativeCommands = [] }: UsePromptAssistOptions): PromptAssistState {
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const trigger = getTrailingPromptTrigger(value);
  const mentionNamespace = trigger?.kind === 'file' ? parseMentionNamespace(trigger.query) : null;

  const useExecutionTargetsQuery = trpc.messageRouter?.queryExecutionTargets?.useQuery ?? NOOP_TARGETS_QUERY;
  const targetsQuery = useExecutionTargetsQuery({ projectId: projectId ?? null }, { enabled: mentionNamespace?.category === 'agent', staleTime: 30_000 });

  const useLinesByProjectQuery = trpc.lineRouter?.queryLinesByProject?.useQuery ?? NOOP_LINES_QUERY;
  const linesByProjectQuery = useLinesByProjectQuery(
    { projectId: projectId ?? '' },
    {
      enabled: mentionNamespace?.category === 'line' && Boolean(projectId),
      staleTime: 30_000,
    },
  );

  const useGlobalLinesQuery = trpc.lineRouter?.queryLines?.useQuery ?? NOOP_LINES_QUERY;
  const globalLinesQuery = useGlobalLinesQuery(undefined, {
    enabled: mentionNamespace?.category === 'line' && !projectId,
    staleTime: 30_000,
  });

  const useConversationsQuery = trpc.conversationRouter?.queryConversations?.useQuery ?? NOOP_CONVERSATIONS_QUERY;
  const conversationsQuery = useConversationsQuery(projectId ? { projectId } : {}, { enabled: mentionNamespace?.category === 'chat', staleTime: 15_000 });

  const useTasksQuery = trpc.taskRouter?.queryTasks?.useQuery ?? NOOP_TASKS_QUERY;
  const tasksQuery = useTasksQuery(projectId ? { projectId } : {}, {
    enabled: mentionNamespace?.category === 'task',
    staleTime: 15_000,
  });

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
        ...BUILTIN_COMMANDS.map((command) => ({
          ...command,
          origin: 'builtin' as const,
        })),
        ...harnessCommands.map((command) => ({
          ...command,
          origin: 'harness' as const,
        })),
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

    // Namespace mode: @file, @agent, @line, @chat, @task
    if (mentionNamespace) {
      if (mentionNamespace.category === 'file') {
        const fileFilter = mentionNamespace.filter.trim();
        const matches = uniqFiles(fileCandidates)
          .filter((file) => scoreText(file.name, fileFilter) || scoreText(file.path, fileFilter))
          .slice(0, 50)
          .map((file) => ({
            kind: 'file' as const,
            label: cleanText(file.name, uiText('components.unnamed.file.959d4a')),
            description: cleanText(file.path, uiText('components.path.unavailable.63f0cb')),
            replacement: formatNamespacedFileReplacement(file.path, file.isDirectory),
            isDirectory: file.isDirectory,
            icon: file.icon,
            resolvedIcon: file.resolvedIcon,
          }));
        return matches.length > 0 ? matches : [noMatchesOption({ ...trigger, query: fileFilter })];
      }

      const words = mentionNamespace.filter
        .trim()
        .toLowerCase()
        .replace(/[>:/-]+/g, ' ')
        .split(/\s+/)
        .filter(Boolean);

      if (mentionNamespace.category === 'agent') {
        const allTargets = targetsQuery.data ?? [];
        const filtered = allTargets
          .filter((target) => {
            if (mentionNamespace.explicitModelScope) {
              const haystack = `${target.mentionToken} ${target.harnessLabel} ${target.modelLabel} ${target.displayLabel}`.toLowerCase();
              return target.kind === 'harness-model' && words.every((word) => haystack.includes(word));
            }
            if (words.length === 0) return target.kind === 'agent';
            const haystack =
              `${target.mentionToken} ${target.harnessLabel} ${target.modelLabel} ${target.displayLabel} ${target.description ?? ''}`.toLowerCase();
            return words.every((word) => haystack.includes(word));
          })
          .sort((a, b) => {
            if (a.kind === 'agent' && b.kind !== 'agent') return -1;
            if (b.kind === 'agent' && a.kind !== 'agent') return 1;
            return a.harnessLabel.localeCompare(b.harnessLabel);
          })
          .slice(0, 50)
          .map((target) => ({
            kind: target.kind === 'agent' ? ('agent' as const) : ('harness-model' as const),
            label: target.kind === 'agent' ? `${target.harnessLabel} · ${target.modelLabel}` : `${target.harnessLabel}:${target.modelLabel}`,
            description: target.mentionToken,
            replacement: `${target.mentionToken} `,
          }));
        return filtered.length > 0 ? filtered : [stateOption('agent', 'empty', uiText('prompt.mention.emptyAgents'))];
      }

      if (mentionNamespace.category === 'line') {
        const lines = (projectId ? linesByProjectQuery.data : globalLinesQuery.data) ?? [];
        const matches = lines
          .filter((line) => {
            if (words.length === 0) return true;
            const haystack = `${line.name} ${line.description ?? ''} ${line.id}`.toLowerCase();
            return words.every((word) => haystack.includes(word));
          })
          .slice(0, 40)
          .map((line) => ({
            kind: 'line' as const,
            label: line.name,
            description: `@line:${shortId(line.id)}${line.description?.trim() ? ` · ${line.description.trim()}` : ''}`,
            replacement: `@line:${line.id} `,
          }));
        return matches.length > 0 ? matches : [stateOption('line', 'empty', uiText('prompt.mention.emptyLines'))];
      }

      if (mentionNamespace.category === 'chat') {
        const conversations = conversationsQuery.data ?? [];
        const matches = conversations
          .filter((conv) => {
            if (words.length === 0) return true;
            const haystack = `${conv.title} ${conv.targetName ?? ''} ${conv.id}`.toLowerCase();
            return words.every((word) => haystack.includes(word));
          })
          .slice(0, 40)
          .map((conv) => ({
            kind: 'chat' as const,
            label: cleanText(conv.title, uiText('chat.untitled.224273')),
            description: `@chat:${shortId(conv.id)}${conv.targetName ? ` · ${conv.targetName}` : ''}`,
            replacement: `@chat:${conv.id} `,
          }));
        return matches.length > 0 ? matches : [stateOption('chat', 'empty', uiText('prompt.mention.emptyChats'))];
      }

      const tasks = tasksQuery.data ?? [];
      const matches = tasks
        .filter((task) => {
          if (words.length === 0) return true;
          const haystack = `${task.input ?? ''} ${task.status ?? ''} ${task.id}`.toLowerCase();
          return words.every((word) => haystack.includes(word));
        })
        .slice(0, 40)
        .map((task) => {
          const title = cleanText(task.input?.split('\n')[0]?.slice(0, 80), `Task ${shortId(task.id)}`);
          return {
            kind: 'task' as const,
            label: title,
            description: `@task:${shortId(task.id)}${task.status ? ` · ${task.status}` : ''}`,
            replacement: `@task:${task.id} `,
          };
        });
      return matches.length > 0 ? matches : [stateOption('task', 'empty', uiText('prompt.mention.emptyTasks'))];
    }

    // Default `@` mode: ALWAYS preserve workspace files + show matching @agent / @line / @chat / @task category shortcuts.
    const rawQuery = trigger.query.trim().toLowerCase();
    const categoryOptions: PromptAssistOption[] = MENTION_CATEGORIES.filter((cat) =>
      rawQuery === '' ? true : cat.key.startsWith(rawQuery) || cat.token.slice(1).startsWith(rawQuery),
    ).map((cat) => ({
      kind: 'category' as const,
      icon: cat.icon,
      label: cat.token,
      description: uiText(cat.labelKey),
      replacement: cat.replacement,
    }));

    const fileMatches: PromptAssistOption[] = uniqFiles(fileCandidates)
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

    // Prefix category autocomplete comes first so typing `@a` + Tab completes `@agent:` (same for `@f`, `@l`, `@c`, `@t`),
    // while workspace files remain available right below (and immediately at index 0 for direct file queries like `@README`).
    const combined = [...categoryOptions, ...fileMatches];
    return combined.length > 0 ? combined : [noMatchesOption(trigger)];
  }, [
    commandsQuery.data,
    commandsQuery.isError,
    commandsQuery.isLoading,
    conversationsQuery.data,
    fileCandidates,
    globalLinesQuery.data,
    linesByProjectQuery.data,
    mentionNamespace,
    nativeCommands,
    optionLimit,
    projectId,
    targetsQuery.data,
    tasksQuery.data,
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
            key={`${option.kind}:${option.commandOrigin ?? 'item'}:${option.commandId ?? option.replacement}:${option.label}`}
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
              <Icon name={iconForKind(option.kind, option.icon)} size="sm" className={styles.accentIcon} />
            )}
            <span className={styles.optionBody}>
              <Text as="span" dir="auto" size={12} weight={600} className={styles.optionText}>
                {option.label}
              </Text>
              {option.description && (
                <span
                  dir="auto"
                  className={styles.optionDescription}
                  style={{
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
