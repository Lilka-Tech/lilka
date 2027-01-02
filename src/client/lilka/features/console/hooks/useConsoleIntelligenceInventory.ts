import { useMemo } from 'react';
import { encodeDotAgentsToolId } from '@/client/lilka/features/workshop/editors/tools/dotagentsToolId';
import { trpc } from '@/client/lilka/service';

export type ConsoleScopeTier = 'subproject' | 'project' | 'user';
export type ConsoleToolOrigin = 'dotagents' | 'custom' | 'skill-yaml';
export type ConsoleHookTrigger = 'SessionStart' | 'PreToolUse' | 'Compact' | 'Stop';
export type ConsoleHookSourceKind = 'pack' | 'event' | 'memory';
export type ConsoleHookStatus = 'active' | 'disabled' | 'overridden';

export const CONSOLE_HOOK_TRIGGERS: readonly ConsoleHookTrigger[] = ['SessionStart', 'PreToolUse', 'Compact', 'Stop'] as const;

export const SCOPE_PRECEDENCE_RANK: Record<ConsoleScopeTier, number> = {
  subproject: 0,
  project: 1,
  user: 2,
};

export interface ConsoleToolItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  origin: ConsoleToolOrigin;
  scope: ConsoleScopeTier;
  projectId: string | null;
  projectName: string | null;
  subprojectPath: string | null;
  packSlug: string | null;
  skillId: string | null;
  skillName: string | null;
  relativePath: string;
  runtime: string | null;
  script: string | null;
  readOnly: boolean;
  requiresApproval: boolean;
  overridesGlobal: boolean;
  overriddenByProject: boolean;
  tags: string[];
  source: string | null;
  openRef: string | null;
}

export interface ConsoleHookItem {
  id: string;
  name: string;
  description: string | null;
  trigger: ConsoleHookTrigger;
  runtimeEvent: string;
  sourceKind: ConsoleHookSourceKind;
  packSlug: string | null;
  packName: string | null;
  action: string | null;
  scope: ConsoleScopeTier;
  projectId: string | null;
  projectName: string | null;
  subprojectPath: string | null;
  relativePath: string;
  status: ConsoleHookStatus;
  enabled: boolean;
  overridesGlobal: boolean;
  overriddenByHigherScope: boolean;
  source: string | null;
}

export function mapEventToHookTrigger(event: string): ConsoleHookTrigger {
  switch (event) {
    case 'SessionStart':
    case 'session_start':
    case 'user_message_before':
    case 'user_message_after':
    case 'subagent_start':
      return 'SessionStart';
    case 'PreToolUse':
    case 'tool_calling_before':
    case 'tool_calling_after':
    case 'tool_calling_error':
      return 'PreToolUse';
    case 'Compact':
    case 'PreCompact':
    case 'SessionReset':
    case 'session_reset':
    case 'context_compression_before':
    case 'context_compression_after':
    case 'context_limit_reached':
    case 'context_history_prune':
      return 'Compact';
    default:
      return 'Stop';
  }
}

interface ScopedDotAgentsToolLike {
  slug: string;
  packSlug: string;
  scope: 'user' | 'project';
  projectId: string | null;
  relativePath: string;
  overridesGlobal: boolean;
  overriddenByProject: boolean;
  definition: Record<string, unknown>;
  source: string;
}

interface ScopedDotAgentsHookLike {
  slug: string;
  packSlug?: string | null;
  event: string;
  ref: string;
  scope: 'user' | 'project';
  projectId: string | null;
  relativePath: string;
  overridesGlobal: boolean;
  overriddenByProject: boolean;
  definition: Record<string, unknown>;
  source: string;
}

interface ScopedDotAgentsHookPackLike {
  slug: string;
  scope: 'user' | 'project';
  projectId: string | null;
  relativePath: string;
  overridesGlobal: boolean;
  overriddenByProject: boolean;
  definition: Record<string, unknown>;
  hooks: ScopedDotAgentsHookLike[];
}

export function useConsoleIntelligenceInventory({ search }: { search?: string } = {}) {
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.lineRouter.queryLines.useQuery(undefined, { staleTime: 30_000 });
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const skillsQuery = trpc.skillRouter.querySkillCatalog.useInfiniteQuery(
    { limit: 100, search: search || undefined },
    {
      staleTime: 30_000,
      maxPages: 3,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    },
  );
  const globalToolsQuery = trpc.toolRouter.listGlobalToolCatalog.useQuery(undefined, { staleTime: 30_000 });
  const skillToolsQuery = trpc.skillRouter.listSkillTools.useQuery(undefined, { staleTime: 30_000 });
  const globalHookPacksQuery = trpc.hookConfigurationRouter.listDotAgentsHookPacks.useQuery({ projectId: null }, { staleTime: 30_000 });
  const globalEventHooksQuery = trpc.hookConfigurationRouter.listGlobalHookCatalog.useQuery(undefined, { staleTime: 30_000 });
  const memoryHooksQuery = trpc.hookConfigurationRouter.listScopedMemoryHooks.useQuery(undefined, { staleTime: 30_000 });

  const projects = projectsQuery.data ?? [];
  const projectsById = useMemo(() => {
    const map = new Map<string, { name: string; emoji: string | null }>();
    for (const project of projects) {
      map.set(project.id, { name: project.name, emoji: project.emoji ?? null });
    }
    return map;
  }, [projects]);

  const projectIds = useMemo(() => projects.map((project) => project.id), [projects]);

  const commandQueries = trpc.useQueries((t) => projectIds.map((pid) => t.commandRouter.queryCommands({ projectId: pid }, { staleTime: 30_000 })));
  const customToolQueries = trpc.useQueries((t) => projectIds.map((projectId) => t.customToolRouter.list({ projectId }, { staleTime: 30_000 })));
  const projectToolQueries = trpc.useQueries((t) => projectIds.map((projectId) => t.toolRouter.listProjectTools({ projectId }, { staleTime: 30_000 })));
  const projectHookPackQueries = trpc.useQueries((t) =>
    projectIds.map((projectId) => t.hookConfigurationRouter.listDotAgentsHookPacks({ projectId }, { staleTime: 30_000 })),
  );
  const projectEventHookQueries = trpc.useQueries((t) =>
    projectIds.map((projectId) => t.hookConfigurationRouter.listDotAgentsTsHooks({ projectId }, { staleTime: 30_000 })),
  );

  const skills = useMemo(() => skillsQuery.data?.pages.flatMap((page) => page.items) ?? [], [skillsQuery.data]);

  const commandsByProject = useMemo(() => {
    const map = new Map<string, Array<{ id: string; name: string; description: string | null }>>();
    for (let i = 0; i < projectIds.length; i++) {
      const data = commandQueries[i]?.data as Array<{ id: string; name: string; description?: string | null }> | undefined;
      if (data) {
        map.set(
          projectIds[i],
          data.map((command) => ({
            id: command.id,
            name: command.name,
            description: command.description ?? null,
          })),
        );
      }
    }
    return map;
  }, [projectIds, commandQueries]);

  const tools = useMemo<ConsoleToolItem[]>(() => {
    const items: ConsoleToolItem[] = [];
    const globalTools = (globalToolsQuery.data?.tools ?? []) as ScopedDotAgentsToolLike[];
    const globalToolKeys = new Set(globalTools.map((tool) => `${tool.packSlug}:${tool.slug}`));
    const overriddenGlobalToolKeys = new Set<string>();

    // 1. Project .agents/tools/
    for (let index = 0; index < projectIds.length; index++) {
      const projectId = projectIds[index];
      const projectName = projectsById.get(projectId)?.name ?? null;
      const projectTools = (projectToolQueries[index]?.data?.tools ?? []) as ScopedDotAgentsToolLike[];
      for (const tool of projectTools) {
        const key = `${tool.packSlug}:${tool.slug}`;
        const overridesGlobal = globalToolKeys.has(key);
        if (overridesGlobal) overriddenGlobalToolKeys.add(key);
        const def = tool.definition ?? {};
        items.push({
          id: `dotagents:project:${projectId}:${tool.packSlug}:${tool.slug}`,
          name: String(def.display_name ?? def.name ?? tool.slug),
          slug: tool.slug,
          description: typeof def.description === 'string' ? def.description : null,
          origin: 'dotagents',
          scope: 'project',
          projectId,
          projectName,
          subprojectPath: null,
          packSlug: tool.packSlug,
          skillId: null,
          skillName: null,
          relativePath: tool.relativePath,
          runtime: typeof def.runtime === 'string' ? def.runtime : typeof def.kind === 'string' ? def.kind : 'typescript',
          script: null,
          readOnly: def.readOnly === true || def.read_only === true,
          requiresApproval: def.requiresApproval === true || def.requires_approval === true,
          overridesGlobal,
          overriddenByProject: false,
          tags: Array.isArray(def.tags) ? def.tags.map(String) : [],
          source: tool.source ?? null,
          openRef: encodeDotAgentsToolId('project', tool.packSlug, tool.slug),
        });
      }
    }

    // 2. Project SQLite custom/composed tools
    for (let index = 0; index < projectIds.length; index++) {
      const projectId = projectIds[index];
      const projectName = projectsById.get(projectId)?.name ?? null;
      const customTools = (customToolQueries[index]?.data?.tools ?? []) as Array<{
        ref: string;
        name: string;
        displayName?: string | null;
        description?: string | null;
        executor?: { type?: string } | null;
      }>;
      for (const tool of customTools) {
        items.push({
          id: `custom:project:${projectId}:${tool.ref}`,
          name: tool.displayName?.trim() || tool.name,
          slug: tool.ref,
          description: tool.description ?? null,
          origin: 'custom',
          scope: 'project',
          projectId,
          projectName,
          subprojectPath: null,
          packSlug: null,
          skillId: null,
          skillName: null,
          relativePath: `.agents/tools/${tool.ref}`,
          runtime: tool.executor?.type ?? 'custom',
          script: null,
          readOnly: false,
          requiresApproval: false,
          overridesGlobal: false,
          overriddenByProject: false,
          tags: [],
          source: null,
          openRef: tool.ref,
        });
      }
    }

    // 3. Skill scripts adapted as tools (.agents/skills/{nome}/tool.yaml)
    for (const adapted of skillToolsQuery.data ?? []) {
      const projectName = adapted.projectId ? (projectsById.get(adapted.projectId)?.name ?? null) : null;
      items.push({
        id: `skill-yaml:${adapted.id}`,
        name: adapted.name,
        slug: adapted.name,
        description: adapted.description || null,
        origin: 'skill-yaml',
        scope: adapted.scope,
        projectId: adapted.projectId,
        projectName,
        subprojectPath: adapted.subprojectPath,
        packSlug: null,
        skillId: adapted.skillId,
        skillName: adapted.skillName,
        relativePath: adapted.relativePath,
        runtime: adapted.runner,
        script: adapted.script,
        readOnly: false,
        requiresApproval: adapted.requiresApproval,
        overridesGlobal: false,
        overriddenByProject: false,
        tags: adapted.tags,
        source: adapted.rawYaml,
        openRef: adapted.skillId,
      });
    }

    // 4. Global ~/.agents/tools/ (User scope)
    for (const tool of globalTools) {
      const key = `${tool.packSlug}:${tool.slug}`;
      const def = tool.definition ?? {};
      items.push({
        id: `dotagents:user:${tool.packSlug}:${tool.slug}`,
        name: String(def.display_name ?? def.name ?? tool.slug),
        slug: tool.slug,
        description: typeof def.description === 'string' ? def.description : null,
        origin: 'dotagents',
        scope: 'user',
        projectId: null,
        projectName: null,
        subprojectPath: null,
        packSlug: tool.packSlug,
        skillId: null,
        skillName: null,
        relativePath: tool.relativePath,
        runtime: typeof def.runtime === 'string' ? def.runtime : typeof def.kind === 'string' ? def.kind : 'typescript',
        script: null,
        readOnly: def.readOnly === true || def.read_only === true,
        requiresApproval: def.requiresApproval === true || def.requires_approval === true,
        overridesGlobal: false,
        overriddenByProject: overriddenGlobalToolKeys.has(key),
        tags: Array.isArray(def.tags) ? def.tags.map(String) : [],
        source: tool.source ?? null,
        openRef: encodeDotAgentsToolId('user', tool.packSlug, tool.slug),
      });
    }

    return items.sort((a, b) => {
      const rankDiff = SCOPE_PRECEDENCE_RANK[a.scope] - SCOPE_PRECEDENCE_RANK[b.scope];
      if (rankDiff !== 0) return rankDiff;
      return a.name.localeCompare(b.name);
    });
  }, [globalToolsQuery.data, projectIds, projectsById, projectToolQueries, customToolQueries, skillToolsQuery.data]);

  const hooks = useMemo<ConsoleHookItem[]>(() => {
    const items: ConsoleHookItem[] = [];
    const seen = new Set<string>();

    const addHook = (item: ConsoleHookItem) => {
      if (seen.has(item.id)) return;
      seen.add(item.id);
      items.push(item);
    };

    const pushPackHooks = (packs: readonly ScopedDotAgentsHookPackLike[], onlyScope?: 'user' | 'project') => {
      for (const pack of packs) {
        if (onlyScope && pack.scope !== onlyScope) continue;
        const packEnabled = pack.definition?.enabled !== false;
        const packName = typeof pack.definition?.name === 'string' && pack.definition.name.trim() ? pack.definition.name : pack.slug;
        const projectName = pack.projectId ? (projectsById.get(pack.projectId)?.name ?? null) : null;
        for (const hook of pack.hooks) {
          const hookEnabled = packEnabled && hook.definition?.enabled !== false;
          const overridden = Boolean(hook.overriddenByProject || pack.overriddenByProject);
          addHook({
            id: `pack:${pack.scope}:${pack.projectId ?? 'user'}:${pack.slug}:${hook.slug}`,
            name: typeof hook.definition?.name === 'string' && hook.definition.name.trim() ? hook.definition.name : hook.slug,
            description: typeof hook.definition?.description === 'string' && hook.definition.description.trim() ? hook.definition.description : null,
            trigger: mapEventToHookTrigger(hook.event),
            runtimeEvent: hook.event,
            sourceKind: 'pack',
            packSlug: pack.slug,
            packName,
            action: null,
            scope: pack.scope,
            projectId: pack.projectId,
            projectName,
            subprojectPath: null,
            relativePath: hook.relativePath,
            enabled: hookEnabled,
            overridesGlobal: Boolean(hook.overridesGlobal || pack.overridesGlobal),
            overriddenByHigherScope: overridden,
            status: !hookEnabled ? 'disabled' : overridden ? 'overridden' : 'active',
            source: hook.source ?? null,
          });
        }
      }
    };

    const pushEventHooks = (list: readonly ScopedDotAgentsHookLike[], onlyScope?: 'user' | 'project') => {
      for (const hook of list) {
        if (onlyScope && hook.scope !== onlyScope) continue;
        const hookEnabled = hook.definition?.enabled !== false;
        const overridden = Boolean(hook.overriddenByProject);
        const projectName = hook.projectId ? (projectsById.get(hook.projectId)?.name ?? null) : null;
        addHook({
          id: `event:${hook.scope}:${hook.projectId ?? 'user'}:${hook.event}:${hook.slug}`,
          name: typeof hook.definition?.name === 'string' && hook.definition.name.trim() ? hook.definition.name : hook.slug,
          description: typeof hook.definition?.description === 'string' && hook.definition.description.trim() ? hook.definition.description : null,
          trigger: mapEventToHookTrigger(hook.event),
          runtimeEvent: hook.event,
          sourceKind: 'event',
          packSlug: null,
          packName: null,
          action: null,
          scope: hook.scope,
          projectId: hook.projectId,
          projectName,
          subprojectPath: null,
          relativePath: hook.relativePath,
          enabled: hookEnabled,
          overridesGlobal: Boolean(hook.overridesGlobal),
          overriddenByHigherScope: overridden,
          status: !hookEnabled ? 'disabled' : overridden ? 'overridden' : 'active',
          source: hook.source ?? null,
        });
      }
    };

    // Project TS hook packs & event hooks
    for (let index = 0; index < projectIds.length; index++) {
      const packs = (projectHookPackQueries[index]?.data?.packs ?? []) as ScopedDotAgentsHookPackLike[];
      pushPackHooks(packs, 'project');
      const eventHooks = (projectEventHookQueries[index]?.data?.hooks ?? []) as ScopedDotAgentsHookLike[];
      pushEventHooks(eventHooks, 'project');
    }

    // Global TS hook packs & event hooks (mark overridden when a project hook overrides the same ref)
    const projectPackRefs = new Set(items.filter((i) => i.sourceKind === 'pack' && i.scope === 'project').map((i) => `${i.packSlug}/${i.name}`));
    const projectEventRefs = new Set(items.filter((i) => i.sourceKind === 'event' && i.scope === 'project').map((i) => `${i.runtimeEvent}/${i.name}`));

    const globalPacks = ((globalHookPacksQuery.data?.packs ?? []) as ScopedDotAgentsHookPackLike[]).map((pack) => ({
      ...pack,
      hooks: pack.hooks.map((hook) => ({
        ...hook,
        overriddenByProject:
          hook.overriddenByProject || projectPackRefs.has(`${pack.slug}/${typeof hook.definition?.name === 'string' ? hook.definition.name : hook.slug}`),
      })),
    }));
    pushPackHooks(globalPacks, 'user');

    const globalEvents = ((globalEventHooksQuery.data?.hooks ?? []) as ScopedDotAgentsHookLike[]).map((hook) => ({
      ...hook,
      overriddenByProject:
        hook.overriddenByProject || projectEventRefs.has(`${hook.event}/${typeof hook.definition?.name === 'string' ? hook.definition.name : hook.slug}`),
    }));
    pushEventHooks(globalEvents, 'user');

    // Declarative memory.yaml hooks (Subproject > Project > User)
    const memoryEntries = memoryHooksQuery.data?.hooks ?? [];
    const subprojectKeys = new Set(memoryEntries.filter((e) => e.scope === 'subproject').map((e) => `${e.projectId ?? ''}:${e.event}:${e.id}`));
    const projectKeys = new Set(memoryEntries.filter((e) => e.scope === 'project').map((e) => `${e.event}:${e.id}`));
    const subprojectEventIds = new Set(memoryEntries.filter((e) => e.scope === 'subproject').map((e) => `${e.event}:${e.id}`));

    for (const entry of memoryEntries) {
      const overridden =
        (entry.scope === 'project' && subprojectKeys.has(`${entry.projectId ?? ''}:${entry.event}:${entry.id}`)) ||
        (entry.scope === 'user' && (projectKeys.has(`${entry.event}:${entry.id}`) || subprojectEventIds.has(`${entry.event}:${entry.id}`)));
      const overridesGlobal =
        entry.scope !== 'user' && memoryEntries.some((other) => other.scope === 'user' && other.event === entry.event && other.id === entry.id);
      const projectName = entry.projectId ? (projectsById.get(entry.projectId)?.name ?? null) : null;
      addHook({
        id: `memory:${entry.scope}:${entry.projectId ?? 'user'}:${entry.subprojectPath ?? ''}:${entry.event}:${entry.id}`,
        name: entry.id,
        description: entry.when ? `${entry.action} · when ${entry.when}` : entry.action,
        trigger: mapEventToHookTrigger(entry.event),
        runtimeEvent: entry.event,
        sourceKind: 'memory',
        packSlug: null,
        packName: null,
        action: entry.action,
        scope: entry.scope,
        projectId: entry.projectId,
        projectName,
        subprojectPath: entry.subprojectPath,
        relativePath: entry.relativePath,
        enabled: entry.enabled,
        overridesGlobal,
        overriddenByHigherScope: overridden,
        status: !entry.enabled ? 'disabled' : overridden ? 'overridden' : 'active',
        source: null,
      });
    }

    return items.sort((a, b) => {
      const scopeDiff = SCOPE_PRECEDENCE_RANK[a.scope] - SCOPE_PRECEDENCE_RANK[b.scope];
      if (scopeDiff !== 0) return scopeDiff;
      const statusOrder: Record<ConsoleHookStatus, number> = { active: 0, overridden: 1, disabled: 2 };
      const statusDiff = statusOrder[a.status] - statusOrder[b.status];
      if (statusDiff !== 0) return statusDiff;
      return a.name.localeCompare(b.name);
    });
  }, [projectIds, projectsById, projectHookPackQueries, projectEventHookQueries, globalHookPacksQuery.data, globalEventHooksQuery.data, memoryHooksQuery.data]);

  const commandCount = useMemo(() => {
    let total = 0;
    for (const list of commandsByProject.values()) total += list.length;
    return total;
  }, [commandsByProject]);

  const counts = useMemo(
    () => ({
      agents: agentsQuery.data ? agentsQuery.data.length : undefined,
      lines: agenciesQuery.data ? agenciesQuery.data.length : undefined,
      commands: projectsQuery.data ? commandCount : undefined,
      skills: skillsQuery.data ? skills.length : undefined,
      tools: globalToolsQuery.data || skillToolsQuery.data || projectsQuery.data ? tools.length : undefined,
      hooks: globalHookPacksQuery.data || globalEventHooksQuery.data || memoryHooksQuery.data ? hooks.length : undefined,
    }),
    [
      agentsQuery.data,
      agenciesQuery.data,
      projectsQuery.data,
      commandCount,
      skillsQuery.data,
      skills.length,
      globalToolsQuery.data,
      skillToolsQuery.data,
      tools.length,
      globalHookPacksQuery.data,
      globalEventHooksQuery.data,
      memoryHooksQuery.data,
      hooks.length,
    ],
  );

  const isLoadingTools =
    projectsQuery.isLoading ||
    globalToolsQuery.isLoading ||
    skillToolsQuery.isLoading ||
    projectToolQueries.some((q) => q?.isLoading) ||
    customToolQueries.some((q) => q?.isLoading);

  const hasToolsError =
    projectsQuery.isError ||
    globalToolsQuery.isError ||
    skillToolsQuery.isError ||
    projectToolQueries.some((q) => q?.isError) ||
    customToolQueries.some((q) => q?.isError);

  const isLoadingHooks =
    projectsQuery.isLoading ||
    globalHookPacksQuery.isLoading ||
    globalEventHooksQuery.isLoading ||
    memoryHooksQuery.isLoading ||
    projectHookPackQueries.some((q) => q?.isLoading) ||
    projectEventHookQueries.some((q) => q?.isLoading);

  const hasHooksError =
    projectsQuery.isError ||
    globalHookPacksQuery.isError ||
    globalEventHooksQuery.isError ||
    memoryHooksQuery.isError ||
    projectHookPackQueries.some((q) => q?.isError) ||
    projectEventHookQueries.some((q) => q?.isError);

  return {
    agents: agentsQuery.data ?? [],
    agencies: agenciesQuery.data ?? [],
    projects,
    projectsById,
    commandsByProject,
    skills,
    tools,
    hooks,
    counts,
    skillsQuery,
    agentsQuery,
    agenciesQuery,
    projectsQuery,
    commandQueries,
    customToolQueries,
    isLoadingTools,
    hasToolsError,
    isLoadingHooks,
    hasHooksError,
  };
}
