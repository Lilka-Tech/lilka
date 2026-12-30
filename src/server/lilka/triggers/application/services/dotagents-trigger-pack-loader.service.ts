import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import {
  DOTAGENTS_DIR,
  DOTAGENTS_LAYOUT,
  isValidDotAgentsSlug,
  parseFrontmatterMarkdown,
  serializeFrontmatterMarkdown,
  toDotAgentsSlug,
} from '@/server/shared/dotagents';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { TriggerRuntimeNotifierContract } from '../../domain/contracts/trigger-runtime-notifier.contract';
import type { TriggerEntity } from '../../domain/entities/trigger.entity';
import { TriggerRepository } from '../../domain/repositories/trigger.repository';
import {
  findOfficialTriggerPack,
  OFFICIAL_TRIGGER_PACKS,
  type OfficialTriggerPackDefinition,
  type TriggerEvalAction,
  type TriggerEvalOptions,
  type TriggerTargetKind,
} from '../../outbound/catalog/official-trigger-packs.catalog';

export type TriggerPackScope = 'user' | 'project';

export interface TriggerPackYamlManifest {
  slug: string;
  name: string;
  description: string;
  version: string;
  publisher?: string;
  enabled: boolean;
  tags: string[];
}

export interface ScopedPackTrigger {
  slug: string;
  name: string;
  description?: string;
  type: TriggerType;
  active: boolean;
  targetKind: TriggerTargetKind;
  evalAction?: TriggerEvalAction | null;
  evalSuiteSlug?: string | null;
  evalOptions?: TriggerEvalOptions | null;
  folderPath?: string | null;
  filePattern?: string | null;
  watchForAdditions?: boolean;
  watchForModifications?: boolean;
  cronExpression?: string | null;
  timezone?: string | null;
  idleDuration?: string | null;
  runOnce?: boolean;
  sourceLineRef?: string | null;
  agencyRef?: string | null;
  agentRef?: string | null;
  body?: string;
  relativePath: string;
}

export interface ScopedTriggerPack {
  slug: string;
  name: string;
  description: string;
  version: string;
  publisher?: string;
  enabled: boolean;
  tags: string[];
  scope: TriggerPackScope;
  projectId: string | null;
  overridesGlobal: boolean;
  overriddenByProject: boolean;
  triggers: ScopedPackTrigger[];
}

export interface OfficialTriggerPackSummary {
  slug: string;
  name: string;
  description: string;
  version: string;
  publisher: string;
  tags: string[];
  publishedAt: string;
  triggers: Array<{
    slug: string;
    name: string;
    description: string;
    type: TriggerType;
    targetKind: TriggerTargetKind;
    evalAction?: TriggerEvalAction;
    active: boolean;
  }>;
  installedInUser: boolean;
  installedInProject: boolean;
}

const VALID_TRIGGER_TYPES = new Set<string>(Object.values(TriggerType));
const VALID_EVAL_ACTIONS = new Set<string>(['run_suite', 'run_regression_suites', 'consolidate_signals']);
const VALID_TARGET_KINDS = new Set<string>(['agency', 'agent', 'conversation', 'eval']);

function assertSafeSlug(value: string, label: string): string {
  const normalized = toDotAgentsSlug(value, 80, '');
  if (!normalized || !isValidDotAgentsSlug(normalized)) {
    throw new BadRequestException(`Invalid ${label} slug: "${value}"`);
  }
  return normalized;
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function parseEvalOptions(raw: unknown): TriggerEvalOptions | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const out: TriggerEvalOptions = {};
  if (record.mode === 'lightweight' || record.mode === 'sandbox') out.mode = record.mode;
  if (Array.isArray(record.modes)) {
    out.modes = record.modes.filter((item): item is 'lightweight' | 'sandbox' => item === 'lightweight' || item === 'sandbox');
  }
  if (typeof record.autoMatchChangedPath === 'boolean') out.autoMatchChangedPath = record.autoMatchChangedPath;
  if (typeof record.matchSourceAgency === 'boolean') out.matchSourceAgency = record.matchSourceAgency;
  return Object.keys(out).length > 0 ? out : null;
}

function buildEvalFrontmatter(trigger: Omit<ScopedPackTrigger, 'relativePath'>): Record<string, unknown> {
  return {
    ...(trigger.evalAction ? { eval_action: trigger.evalAction } : {}),
    ...(trigger.evalSuiteSlug ? { eval_suite_slug: trigger.evalSuiteSlug } : {}),
    ...(trigger.evalOptions?.mode ? { eval_mode: trigger.evalOptions.mode } : {}),
    ...(trigger.evalOptions ? { eval_options: trigger.evalOptions } : {}),
  };
}

function buildScheduleAndWatchFrontmatter(trigger: Omit<ScopedPackTrigger, 'relativePath'>): Record<string, unknown> {
  const watchFields =
    trigger.type === TriggerType.FILE_WATCH
      ? {
          watch_additions: trigger.watchForAdditions ?? true,
          watch_modifications: trigger.watchForModifications ?? true,
        }
      : {};
  return {
    ...(trigger.folderPath ? { folder: trigger.folderPath } : {}),
    ...(trigger.filePattern ? { file_pattern: trigger.filePattern } : {}),
    ...watchFields,
    ...(trigger.cronExpression ? { cron: trigger.cronExpression } : {}),
    ...(trigger.timezone ? { timezone: trigger.timezone } : {}),
    ...(trigger.idleDuration ? { idle_duration: trigger.idleDuration } : {}),
    ...(trigger.runOnce ? { run_once: true } : {}),
  };
}

function serializePackTriggerMarkdown(trigger: Omit<ScopedPackTrigger, 'relativePath'>): string {
  const frontmatter: Record<string, unknown> = {
    id: trigger.slug,
    name: trigger.name,
    ...(trigger.description ? { description: trigger.description } : {}),
    type: trigger.type,
    active: trigger.active,
    target_kind: trigger.targetKind,
    ...buildEvalFrontmatter(trigger),
    ...buildScheduleAndWatchFrontmatter(trigger),
    ...(trigger.sourceLineRef ? { source_line: trigger.sourceLineRef } : {}),
    ...(trigger.agencyRef ? { line: trigger.agencyRef } : {}),
    ...(trigger.agentRef ? { agent: trigger.agentRef } : {}),
  };
  return serializeFrontmatterMarkdown(frontmatter, trigger.body?.trim() ?? '');
}

function parseTriggerEnums(frontmatter: Record<string, unknown>): {
  type: TriggerType;
  targetKind: TriggerTargetKind;
  evalAction: TriggerEvalAction | null;
} {
  const rawType = optionalText(frontmatter.type) ?? TriggerType.CRON;
  const type = VALID_TRIGGER_TYPES.has(rawType) ? (rawType as TriggerType) : TriggerType.CRON;
  const rawTargetKind = optionalText(frontmatter.target_kind ?? frontmatter.targetKind) ?? 'eval';
  const targetKind = (VALID_TARGET_KINDS.has(rawTargetKind) ? rawTargetKind : 'eval') as TriggerTargetKind;
  const rawAction = optionalText(frontmatter.eval_action ?? frontmatter.evalAction);
  const evalAction = rawAction && VALID_EVAL_ACTIONS.has(rawAction) ? (rawAction as TriggerEvalAction) : null;
  return { type, targetKind, evalAction };
}

function parseEvalMetadata(frontmatter: Record<string, unknown>): {
  evalSuiteSlug: string | null;
  evalOptions: TriggerEvalOptions | null;
} {
  const modeFromTop = frontmatter.eval_mode === 'lightweight' || frontmatter.eval_mode === 'sandbox' ? frontmatter.eval_mode : undefined;
  const parsedOptions = parseEvalOptions(frontmatter.eval_options ?? frontmatter.evalOptions);
  return {
    evalSuiteSlug: optionalText(frontmatter.eval_suite_slug ?? frontmatter.evalSuiteSlug),
    evalOptions: modeFromTop ? { ...(parsedOptions ?? {}), mode: modeFromTop } : parsedOptions,
  };
}

function optionalBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function parsePackTriggerMarkdown(source: string, fallbackSlug: string, relativePath: string): ScopedPackTrigger {
  const { frontmatter, body } = parseFrontmatterMarkdown(source);
  const { type, targetKind, evalAction } = parseTriggerEnums(frontmatter);
  const { evalSuiteSlug, evalOptions } = parseEvalMetadata(frontmatter);

  return {
    slug: optionalText(frontmatter.id) ?? fallbackSlug,
    name: optionalText(frontmatter.name) ?? fallbackSlug,
    description: optionalText(frontmatter.description) ?? undefined,
    type,
    active: optionalBoolean(frontmatter.active, true),
    targetKind,
    evalAction,
    evalSuiteSlug,
    evalOptions,
    folderPath: optionalText(frontmatter.folder ?? frontmatter.folder_path ?? frontmatter.folderPath),
    filePattern: optionalText(frontmatter.file_pattern ?? frontmatter.filePattern),
    watchForAdditions: optionalBoolean(frontmatter.watch_additions, true),
    watchForModifications: optionalBoolean(frontmatter.watch_modifications, false),
    cronExpression: optionalText(frontmatter.cron ?? frontmatter.cron_expression ?? frontmatter.cronExpression),
    timezone: optionalText(frontmatter.timezone),
    idleDuration: optionalText(frontmatter.idle_duration ?? frontmatter.idleDuration),
    runOnce: optionalBoolean(frontmatter.run_once, false),
    sourceLineRef: optionalText(frontmatter.source_line ?? frontmatter.source_agency),
    agencyRef: optionalText(frontmatter.line ?? frontmatter.agency),
    agentRef: optionalText(frontmatter.agent),
    body: body.trim() || undefined,
    relativePath,
  };
}

function buildPackTriggerRecord(
  triggerSlug: string,
  input: Parameters<DotAgentsTriggerPackLoaderService['savePackTrigger']>[0],
): Omit<ScopedPackTrigger, 'relativePath'> {
  return {
    slug: triggerSlug,
    name: input.name?.trim() || triggerSlug,
    description: input.description?.trim() || undefined,
    type: input.type,
    active: input.active ?? true,
    targetKind: input.targetKind ?? 'eval',
    evalAction: input.evalAction ?? null,
    evalSuiteSlug: input.evalSuiteSlug ?? null,
    evalOptions: input.evalOptions ?? null,
    folderPath: input.folderPath ?? null,
    filePattern: input.filePattern ?? null,
    watchForAdditions: input.watchForAdditions ?? true,
    watchForModifications: input.watchForModifications ?? false,
    cronExpression: input.cronExpression ?? null,
    timezone: input.timezone ?? null,
    idleDuration: input.idleDuration ?? null,
    runOnce: input.runOnce ?? false,
    sourceLineRef: input.sourceLineRef ?? null,
    agencyRef: input.agencyRef ?? null,
    agentRef: input.agentRef ?? null,
    body: input.body,
  };
}

async function ensurePackManifestFile(packDir: string, packSlug: string): Promise<void> {
  const manifestPath = join(packDir, 'pack.yaml');
  const hasManifest = await stat(manifestPath)
    .then(() => true)
    .catch(() => false);
  if (hasManifest) return;
  await writeFile(manifestPath, stringifyYaml({ slug: packSlug, name: packSlug, description: '', version: '1.0.0', enabled: true, tags: [] }), 'utf8');
}

function buildSyncedTriggerFields(projectId: string, pack: ScopedTriggerPack, trigger: ScopedPackTrigger, projectRoot: string | null) {
  const resolvedFolder =
    trigger.folderPath && projectRoot && !trigger.folderPath.startsWith('/') ? resolve(projectRoot, trigger.folderPath) : (trigger.folderPath ?? null);
  return {
    projectId,
    type: trigger.type,
    name: trigger.name,
    isActive: pack.enabled && trigger.active,
    folderPath: resolvedFolder,
    filePattern: trigger.filePattern ?? null,
    watchForAdditions: trigger.watchForAdditions ?? true,
    watchForModifications: trigger.watchForModifications ?? false,
    cronExpression: trigger.cronExpression ?? null,
    timezone: trigger.timezone ?? null,
    idleDuration: trigger.idleDuration ?? null,
    runOnce: trigger.runOnce ?? false,
    packSlug: pack.slug,
    packScope: pack.scope,
    packTriggerSlug: trigger.slug,
    targetKind: trigger.targetKind,
    evalAction: trigger.evalAction ?? null,
    evalSuiteSlug: trigger.evalSuiteSlug ?? null,
    evalOptionsJson: trigger.evalOptions ? JSON.stringify(trigger.evalOptions) : null,
  };
}

@Injectable()
export class DotAgentsTriggerPackLoaderService {
  constructor(
    @Optional() private readonly triggerRepository?: TriggerRepository,
    @Optional() private readonly runtimeNotifier?: TriggerRuntimeNotifierContract,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async listTriggerPacks(input?: { projectId?: string | null; projectAgentsRoot?: string; userAgentsRoot?: string }): Promise<ScopedTriggerPack[]> {
    const userRoot = input?.userAgentsRoot ?? resolveDotAgentsUserRoot();
    const projectRoot = input?.projectAgentsRoot ?? (await this.resolveProjectAgentsRoot(input?.projectId ?? null));
    const userPacks = await this.scanScope(userRoot, 'user', null);
    const projectPacks = projectRoot ? await this.scanScope(projectRoot, 'project', input?.projectId ?? null) : [];
    const userSlugs = new Set(userPacks.map((pack) => pack.slug));
    const projectSlugs = new Set(projectPacks.map((pack) => pack.slug));
    return [...userPacks, ...projectPacks].map((pack) => ({
      ...pack,
      overridesGlobal: pack.scope === 'project' && userSlugs.has(pack.slug),
      overriddenByProject: pack.scope === 'user' && projectSlugs.has(pack.slug),
    }));
  }

  async resolveEffectivePacks(input?: { projectId?: string | null; projectAgentsRoot?: string; userAgentsRoot?: string }): Promise<ScopedTriggerPack[]> {
    const all = await this.listTriggerPacks(input);
    const bySlug = new Map<string, ScopedTriggerPack>();
    for (const pack of all) {
      if (pack.scope === 'user') bySlug.set(pack.slug, pack);
    }
    for (const pack of all) {
      if (pack.scope === 'project') bySlug.set(pack.slug, pack);
    }
    return [...bySlug.values()];
  }

  async createTriggerPack(input: {
    scope: TriggerPackScope;
    projectId?: string | null;
    packSlug: string;
    name?: string;
    description?: string;
    version?: string;
    publisher?: string;
    tags?: string[];
    enabled?: boolean;
    projectAgentsRoot?: string;
    userAgentsRoot?: string;
  }): Promise<ScopedTriggerPack> {
    const slug = assertSafeSlug(input.packSlug, 'trigger pack');
    const agentsRoot = await this.requireScopeAgentsRoot(input.scope, input.projectId ?? null, input.projectAgentsRoot, input.userAgentsRoot);
    const packDir = join(agentsRoot, DOTAGENTS_LAYOUT.triggersDir, slug);
    await mkdir(packDir, { recursive: true });
    const manifest: TriggerPackYamlManifest = {
      slug,
      name: input.name?.trim() || slug,
      description: input.description?.trim() ?? '',
      version: input.version?.trim() || '1.0.0',
      ...(input.publisher ? { publisher: input.publisher } : {}),
      enabled: input.enabled ?? true,
      tags: input.tags ?? [],
    };
    await writeFile(join(packDir, 'pack.yaml'), stringifyYaml(manifest), 'utf8');
    return {
      ...manifest,
      scope: input.scope,
      projectId: input.scope === 'project' ? (input.projectId ?? null) : null,
      overridesGlobal: false,
      overriddenByProject: false,
      triggers: [],
    };
  }

  async savePackTrigger(input: {
    scope: TriggerPackScope;
    projectId?: string | null;
    packSlug: string;
    triggerSlug: string;
    name?: string;
    description?: string;
    type: TriggerType;
    active?: boolean;
    targetKind?: TriggerTargetKind;
    evalAction?: TriggerEvalAction | null;
    evalSuiteSlug?: string | null;
    evalOptions?: TriggerEvalOptions | null;
    folderPath?: string | null;
    filePattern?: string | null;
    watchForAdditions?: boolean;
    watchForModifications?: boolean;
    cronExpression?: string | null;
    timezone?: string | null;
    idleDuration?: string | null;
    runOnce?: boolean;
    sourceLineRef?: string | null;
    agencyRef?: string | null;
    agentRef?: string | null;
    body?: string;
    projectAgentsRoot?: string;
    userAgentsRoot?: string;
  }): Promise<ScopedPackTrigger> {
    const packSlug = assertSafeSlug(input.packSlug, 'trigger pack');
    const triggerSlug = assertSafeSlug(input.triggerSlug, 'pack trigger');
    const agentsRoot = await this.requireScopeAgentsRoot(input.scope, input.projectId ?? null, input.projectAgentsRoot, input.userAgentsRoot);
    const packDir = join(agentsRoot, DOTAGENTS_LAYOUT.triggersDir, packSlug);
    await mkdir(packDir, { recursive: true });
    await ensurePackManifestFile(packDir, packSlug);

    const trigger = buildPackTriggerRecord(triggerSlug, input);
    const relativePath = `${DOTAGENTS_LAYOUT.triggersDir}/${packSlug}/${triggerSlug}.md`;
    await writeFile(join(packDir, `${triggerSlug}.md`), serializePackTriggerMarkdown(trigger), 'utf8');
    if (input.scope === 'project' && input.projectId) {
      await this.syncProjectPackTriggers(input.projectId, { projectAgentsRoot: input.projectAgentsRoot, userAgentsRoot: input.userAgentsRoot });
    }
    return { ...trigger, relativePath };
  }

  async togglePackTrigger(input: {
    scope: TriggerPackScope;
    projectId?: string | null;
    packSlug: string;
    triggerSlug: string;
    active: boolean;
    projectAgentsRoot?: string;
    userAgentsRoot?: string;
  }): Promise<ScopedPackTrigger> {
    const packSlug = assertSafeSlug(input.packSlug, 'trigger pack');
    const triggerSlug = assertSafeSlug(input.triggerSlug, 'pack trigger');
    const agentsRoot = await this.requireScopeAgentsRoot(input.scope, input.projectId ?? null, input.projectAgentsRoot, input.userAgentsRoot);
    const filePath = join(agentsRoot, DOTAGENTS_LAYOUT.triggersDir, packSlug, `${triggerSlug}.md`);
    const source = await readFile(filePath, 'utf8').catch(() => {
      throw new NotFoundException(`Pack trigger "${packSlug}/${triggerSlug}" not found`);
    });
    const parsed = parsePackTriggerMarkdown(source, triggerSlug, `${DOTAGENTS_LAYOUT.triggersDir}/${packSlug}/${triggerSlug}.md`);
    const updated: ScopedPackTrigger = { ...parsed, active: input.active };
    await writeFile(filePath, serializePackTriggerMarkdown(updated), 'utf8');
    if (input.scope === 'project' && input.projectId) {
      await this.syncProjectPackTriggers(input.projectId, { projectAgentsRoot: input.projectAgentsRoot, userAgentsRoot: input.userAgentsRoot });
    }
    return updated;
  }

  async deletePackTrigger(input: {
    scope: TriggerPackScope;
    projectId?: string | null;
    packSlug: string;
    triggerSlug: string;
    projectAgentsRoot?: string;
    userAgentsRoot?: string;
  }): Promise<{ deleted: true }> {
    const packSlug = assertSafeSlug(input.packSlug, 'trigger pack');
    const triggerSlug = assertSafeSlug(input.triggerSlug, 'pack trigger');
    const agentsRoot = await this.requireScopeAgentsRoot(input.scope, input.projectId ?? null, input.projectAgentsRoot, input.userAgentsRoot);
    await rm(join(agentsRoot, DOTAGENTS_LAYOUT.triggersDir, packSlug, `${triggerSlug}.md`), { force: true });
    if (input.scope === 'project' && input.projectId) {
      await this.syncProjectPackTriggers(input.projectId, { projectAgentsRoot: input.projectAgentsRoot, userAgentsRoot: input.userAgentsRoot });
    }
    return { deleted: true };
  }

  async deleteTriggerPack(input: {
    scope: TriggerPackScope;
    projectId?: string | null;
    packSlug: string;
    projectAgentsRoot?: string;
    userAgentsRoot?: string;
  }): Promise<{ deleted: true }> {
    const packSlug = assertSafeSlug(input.packSlug, 'trigger pack');
    const agentsRoot = await this.requireScopeAgentsRoot(input.scope, input.projectId ?? null, input.projectAgentsRoot, input.userAgentsRoot);
    await rm(join(agentsRoot, DOTAGENTS_LAYOUT.triggersDir, packSlug), { recursive: true, force: true });
    if (input.scope === 'project' && input.projectId) {
      await this.syncProjectPackTriggers(input.projectId, { projectAgentsRoot: input.projectAgentsRoot, userAgentsRoot: input.userAgentsRoot });
    }
    return { deleted: true };
  }

  async listOfficialTriggerPacks(input?: {
    projectId?: string | null;
    projectAgentsRoot?: string;
    userAgentsRoot?: string;
  }): Promise<OfficialTriggerPackSummary[]> {
    const all = await this.listTriggerPacks(input);
    const userSlugs = new Set(all.filter((pack) => pack.scope === 'user').map((pack) => pack.slug));
    const projectSlugs = new Set(all.filter((pack) => pack.scope === 'project').map((pack) => pack.slug));
    return OFFICIAL_TRIGGER_PACKS.map((spec) => ({
      slug: spec.slug,
      name: spec.name,
      description: spec.description,
      version: spec.version,
      publisher: spec.publisher,
      tags: [...spec.tags],
      publishedAt: spec.publishedAt,
      triggers: spec.triggers.map((trigger) => ({
        slug: trigger.slug,
        name: trigger.name,
        description: trigger.description,
        type: trigger.type,
        targetKind: trigger.targetKind,
        ...(trigger.evalAction ? { evalAction: trigger.evalAction } : {}),
        active: trigger.active,
      })),
      installedInUser: userSlugs.has(spec.slug),
      installedInProject: projectSlugs.has(spec.slug),
    }));
  }

  async installOfficialTriggerPack(input: {
    packSlug: string;
    scope: TriggerPackScope;
    projectId?: string | null;
    projectAgentsRoot?: string;
    userAgentsRoot?: string;
  }): Promise<ScopedTriggerPack> {
    const spec: OfficialTriggerPackDefinition | undefined = findOfficialTriggerPack(input.packSlug);
    if (!spec) throw new NotFoundException(`Official trigger pack "${input.packSlug}" not found`);
    await this.createTriggerPack({
      scope: input.scope,
      projectId: input.projectId,
      packSlug: spec.slug,
      name: spec.name,
      description: spec.description,
      version: spec.version,
      publisher: spec.publisher,
      tags: spec.tags,
      enabled: true,
      projectAgentsRoot: input.projectAgentsRoot,
      userAgentsRoot: input.userAgentsRoot,
    });
    const triggers: ScopedPackTrigger[] = [];
    for (const triggerSpec of spec.triggers) {
      const saved = await this.savePackTrigger({
        scope: input.scope,
        projectId: input.projectId,
        packSlug: spec.slug,
        triggerSlug: triggerSpec.slug,
        name: triggerSpec.name,
        description: triggerSpec.description,
        type: triggerSpec.type,
        active: triggerSpec.active,
        targetKind: triggerSpec.targetKind,
        evalAction: triggerSpec.evalAction ?? null,
        evalSuiteSlug: triggerSpec.evalSuiteSlug ?? null,
        evalOptions: triggerSpec.evalOptions ?? null,
        folderPath: triggerSpec.folderPath ?? null,
        filePattern: triggerSpec.filePattern ?? null,
        watchForAdditions: triggerSpec.watchForAdditions ?? true,
        watchForModifications: triggerSpec.watchForModifications ?? false,
        cronExpression: triggerSpec.cronExpression ?? null,
        timezone: triggerSpec.timezone ?? null,
        idleDuration: triggerSpec.idleDuration ?? null,
        runOnce: triggerSpec.runOnce ?? false,
        sourceLineRef: triggerSpec.sourceLineRef ?? null,
        projectAgentsRoot: input.projectAgentsRoot,
        userAgentsRoot: input.userAgentsRoot,
      });
      triggers.push(saved);
    }
    if (input.scope === 'project' && input.projectId) {
      await this.syncProjectPackTriggers(input.projectId, { projectAgentsRoot: input.projectAgentsRoot, userAgentsRoot: input.userAgentsRoot });
    }
    return {
      slug: spec.slug,
      name: spec.name,
      description: spec.description,
      version: spec.version,
      publisher: spec.publisher,
      enabled: true,
      tags: [...spec.tags],
      scope: input.scope,
      projectId: input.scope === 'project' ? (input.projectId ?? null) : null,
      overridesGlobal: false,
      overriddenByProject: false,
      triggers,
    };
  }

  async syncProjectPackTriggers(projectId: string, options?: { projectAgentsRoot?: string; userAgentsRoot?: string }): Promise<TriggerEntity[]> {
    if (!this.triggerRepository) return [];
    const effectivePacks = await this.resolveEffectivePacks({ projectId, ...options });
    const existingRows = (await this.triggerRepository.findAllByProject(projectId)).filter((row) => Boolean(row.packSlug));
    const existingByKey = new Map(existingRows.map((row) => [`${row.packSlug}/${row.packTriggerSlug ?? row.id}`, row]));
    const projectRoot = await this.resolveProjectRoot(projectId);
    const desiredKeys = new Set<string>();
    const synced: TriggerEntity[] = [];

    for (const pack of effectivePacks) {
      for (const trigger of pack.triggers) {
        const key = `${pack.slug}/${trigger.slug}`;
        desiredKeys.add(key);
        const saved = await this.upsertSyncedTrigger(projectId, pack, trigger, projectRoot, existingByKey.get(key));
        if (saved) synced.push(saved);
      }
    }

    await this.removeStalePackTriggers(projectId, existingRows, desiredKeys);
    return synced;
  }

  private async upsertSyncedTrigger(
    projectId: string,
    pack: ScopedTriggerPack,
    trigger: ScopedPackTrigger,
    projectRoot: string | null,
    existing: TriggerEntity | undefined,
  ): Promise<TriggerEntity | null> {
    if (!this.triggerRepository) return null;
    const fields = buildSyncedTriggerFields(projectId, pack, trigger, projectRoot);
    if (existing) {
      const updated = await this.triggerRepository.update({ id: existing.id, ...fields });
      if (updated) this.runtimeNotifier?.notifyUpdated(updated);
      return updated;
    }
    const created = await this.triggerRepository.create({
      ...fields,
      folderPath: fields.folderPath ?? undefined,
      filePattern: fields.filePattern ?? undefined,
      cronExpression: fields.cronExpression ?? undefined,
      timezone: fields.timezone ?? undefined,
      idleDuration: fields.idleDuration ?? undefined,
    });
    this.runtimeNotifier?.notifyCreated(created);
    return created;
  }

  private async removeStalePackTriggers(projectId: string, existingRows: TriggerEntity[], desiredKeys: Set<string>): Promise<void> {
    if (!this.triggerRepository) return;
    for (const row of existingRows) {
      const key = `${row.packSlug}/${row.packTriggerSlug ?? row.id}`;
      if (desiredKeys.has(key)) continue;
      const removed = await this.triggerRepository.remove(projectId, row.id);
      if (removed) this.runtimeNotifier?.notifyDeleted(removed);
    }
  }

  async syncAllProjectPackTriggers(): Promise<void> {
    if (!this.dataSource?.hasMetadata(ProjectEntity)) return;
    const projects = await this.dataSource.getRepository(ProjectEntity).find();
    for (const project of projects) {
      if (!project.localFolderPath) continue;
      await this.syncProjectPackTriggers(project.id).catch(() => undefined);
    }
  }

  private async scanScope(agentsRoot: string, scope: TriggerPackScope, projectId: string | null): Promise<ScopedTriggerPack[]> {
    const triggersDir = join(agentsRoot, DOTAGENTS_LAYOUT.triggersDir);
    const entries = await readdir(triggersDir, { withFileTypes: true }).catch(() => []);
    const packs: ScopedTriggerPack[] = [];
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const packDir = join(triggersDir, entry.name);
      const manifestRaw = await readFile(join(packDir, 'pack.yaml'), 'utf8').catch(() => null);
      if (manifestRaw === null) continue;
      const parsedManifest = (parseYaml(manifestRaw) ?? {}) as Record<string, unknown>;
      const slug = optionalText(parsedManifest.slug) ?? entry.name;
      const packFiles = (await readdir(packDir, { withFileTypes: true }).catch(() => []))
        .filter((file) => file.isFile() && file.name.endsWith('.md'))
        .sort((a, b) => a.name.localeCompare(b.name));
      const triggers: ScopedPackTrigger[] = [];
      for (const file of packFiles) {
        const triggerSlug = file.name.slice(0, -'.md'.length);
        const source = await readFile(join(packDir, file.name), 'utf8').catch(() => null);
        if (source === null) continue;
        triggers.push(parsePackTriggerMarkdown(source, triggerSlug, `${DOTAGENTS_LAYOUT.triggersDir}/${entry.name}/${file.name}`));
      }
      packs.push({
        slug,
        name: optionalText(parsedManifest.name) ?? slug,
        description: optionalText(parsedManifest.description) ?? '',
        version: optionalText(parsedManifest.version) ?? '1.0.0',
        ...(optionalText(parsedManifest.publisher) ? { publisher: optionalText(parsedManifest.publisher)! } : {}),
        enabled: typeof parsedManifest.enabled === 'boolean' ? parsedManifest.enabled : true,
        tags: Array.isArray(parsedManifest.tags) ? parsedManifest.tags.filter((tag): tag is string => typeof tag === 'string') : [],
        scope,
        projectId,
        overridesGlobal: false,
        overriddenByProject: false,
        triggers,
      });
    }
    return packs;
  }

  private async resolveProjectRoot(projectId: string | null): Promise<string | null> {
    if (!projectId || !this.dataSource?.hasMetadata(ProjectEntity)) return null;
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as never });
    return project?.localFolderPath ?? null;
  }

  private async resolveProjectAgentsRoot(projectId: string | null): Promise<string | null> {
    const projectRoot = await this.resolveProjectRoot(projectId);
    return projectRoot ? join(projectRoot, DOTAGENTS_DIR) : null;
  }

  private async requireScopeAgentsRoot(
    scope: TriggerPackScope,
    projectId: string | null,
    explicitProjectAgentsRoot?: string,
    explicitUserAgentsRoot?: string,
  ): Promise<string> {
    if (scope === 'user') return explicitUserAgentsRoot ?? resolveDotAgentsUserRoot();
    if (explicitProjectAgentsRoot) return explicitProjectAgentsRoot;
    const root = await this.resolveProjectAgentsRoot(projectId);
    if (!root) throw new BadRequestException('Project path is unavailable for project-scoped trigger pack');
    return root;
  }
}
