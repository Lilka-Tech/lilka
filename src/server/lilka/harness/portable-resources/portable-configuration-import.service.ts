import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type z } from 'zod';
import { progressiveCapabilityModes, resolveAgentToolUseMode } from '@/server/lilka/agents/domain/services/agent-capability-mode.policy';
import { parseFrontmatterMarkdown } from '@/server/shared/dotagents';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { portableBackendId } from '@/server/shared/portable/backend-id';
import { type ProjectSnapshot, ProjectSnapshotSchema, SkillSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import { isNativeAgentIdentity } from '@/server/shared/types/native-agent-identity';
import { PortableFilesystem } from '../portable/portable-filesystem.service';
import {
  PortableCommandCodec,
  type PortableCommandDocument,
  PortableEvalProposalCodec,
  type PortableEvalProposalDocument,
  PortableTriggerCodec,
  type PortableTriggerDocument,
} from './portable-harness-extras.codecs';
import { PortableAgencyCodec, type PortableAgencyDocument, PortableAgentCodec, type PortableAgentDocument } from './portable-resource.codecs';

const stableId = (ref: string) => (ref.includes(':') ? ref.slice(ref.indexOf(':') + 1) : ref).toLocaleLowerCase();
const scopedRef = (kind: string, id: string) => (id.includes(':') ? id : `${kind}:${id}`);

export type PortableConfigurationImport =
  | {
      kind: 'skill';
      id: string;
      slug: string;
      path: string;
      digest: string;
      files: Array<{ path: string; content: string }>;
      metadata?: { name: string; description: string; clonedFrom?: z.infer<typeof SkillSnapshotSchema>['clonedFrom'] };
      trustReviewRequired: true;
    }
  | {
      kind: 'agent';
      id: string;
      slug: string;
      path: string;
      digest: string;
      document: PortableAgentDocument;
      unresolvedReferences: string[];
      trustReviewRequired: true;
    }
  | {
      kind: 'agency';
      id: string;
      slug: string;
      path: string;
      digest: string;
      document: PortableAgencyDocument;
      unresolvedReferences: string[];
      trustReviewRequired: true;
    }
  | {
      kind: 'command';
      id: string;
      slug: string;
      path: string;
      digest: string;
      document: PortableCommandDocument;
      trustReviewRequired: true;
    }
  | {
      kind: 'trigger';
      id: string;
      slug: string;
      path: string;
      digest: string;
      document: PortableTriggerDocument;
      trustReviewRequired: true;
    }
  | {
      kind: 'eval-proposal';
      id: string;
      slug: string;
      path: string;
      digest: string;
      document: PortableEvalProposalDocument;
      trustReviewRequired: true;
    };

@Injectable()
export class PortableConfigurationImportService {
  constructor(private readonly filesystem: PortableFilesystem) {}

  async inspect(root: string, installedReferences: ReadonlySet<string> = new Set()): Promise<PortableConfigurationImport[]> {
    const trees = await Promise.all(
      ['skills', 'agents', 'lines', 'commands', 'triggers', 'evals/proposals'].map((directory) =>
        this.filesystem.list(root, directory).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return [];
          throw error;
        }),
      ),
    );
    const files = trees.flat();
    const imports: PortableConfigurationImport[] = [];
    const identities = new Set<string>();
    const add = (value: PortableConfigurationImport) => {
      const identity = `${value.kind}:${value.id}`.toLocaleLowerCase();
      if (identities.has(identity)) throw new Error(`Duplicate portable resource identity: ${identity}`);
      identities.add(identity);
      imports.push(value);
    };

    const skillFiles = files.filter((path) => /^skills\/[^/]+\/.+/.test(path));
    for (const slug of [...new Set(skillFiles.map((path) => path.split('/')[1]))].sort()) {
      const packageFiles = skillFiles.filter((path) => path.startsWith(`skills/${slug}/`));
      const skillMdPath = packageFiles.find((path) => path.toLocaleLowerCase() === `skills/${slug}/skill.md`);
      if (!skillMdPath) throw new Error(`Portable Skill ${slug} has no skill.md`);
      const contents = await Promise.all(
        packageFiles.map(async (path) => ({ path: path.slice(`skills/${slug}/`.length), content: await this.filesystem.readText(root, path) })),
      );
      const skillMd = contents.find((file) => file.path.toLocaleLowerCase() === 'skill.md');
      const { frontmatter } = skillMd ? parseFrontmatterMarkdown(skillMd.content) : { frontmatter: {} as Record<string, unknown> };
      const id = typeof frontmatter.id === 'string' && frontmatter.id.trim() ? frontmatter.id.trim() : slug;
      const parsedMetadata =
        typeof frontmatter.name === 'string' && frontmatter.name.trim()
          ? SkillSnapshotSchema.pick({ name: true, description: true, clonedFrom: true }).parse({
              name: frontmatter.name.trim(),
              description: typeof frontmatter.description === 'string' ? frontmatter.description : '',
              ...(frontmatter.cloned_from !== undefined ? { clonedFrom: frontmatter.cloned_from } : {}),
            })
          : undefined;
      add({
        kind: 'skill',
        id,
        slug,
        path: `skills/${slug}`,
        digest: this.digest(contents.map((file) => `${file.path}\0${file.content}`).join('\0')),
        files: contents,
        ...(parsedMetadata ? { metadata: parsedMetadata } : {}),
        trustReviewRequired: true,
      });
    }

    for (const path of files.filter((value) => /^agents\/[^/]+\/agent\.md$/.test(value))) {
      const slug = path.split('/')[1];
      const source = await this.filesystem.readText(root, path);
      const document = PortableAgentCodec.parse(source);
      const refs = [
        ...document.config.backendRequirements,
        ...document.config.modelRequirements,
        ...(document.config.generationModelRef ? [document.config.generationModelRef] : []),
        ...(document.config.modelDefinitions ?? []).flatMap((model) =>
          (model.executionSequence ?? []).map((entry) => entry.ref ?? `${entry.type === 'acp' ? 'acp-provider' : 'model'}:${entry.id}`),
        ),
        ...document.config.skillRefs,
        ...document.config.mcpRefs,
        ...document.config.toolRefs.filter((ref) => ref.startsWith('tool:')),
        ...(document.config.advisorBindings ?? []).map((binding) => binding.agentRef),
      ];
      add({
        kind: 'agent',
        id: document.metadata.id,
        slug,
        path,
        digest: this.digest(this.canonicalAgentSource(document)),
        document,
        unresolvedReferences: this.unresolved(refs, new Set([...installedReferences, ...(document.config.modelDefinitions ?? []).map((model) => model.ref)])),
        trustReviewRequired: true,
      });
    }

    for (const path of files.filter((value) => /^lines\/[^/]+\/line\.md$/.test(value))) {
      const slug = path.split('/')[1];
      const source = await this.filesystem.readText(root, path);
      const document = PortableAgencyCodec.parse(source);
      this.assertAgencyReferences(document);
      const refs = document.config.steps.flatMap((step) => [step.agentRef, step.subAgencyRef].filter((value): value is string => Boolean(value)));
      const processing = document.config.conversationProcessing;
      if (processing)
        refs.push(
          ...[processing.decisionAgentId, processing.draftingAgentId, ...processing.routes.map((route) => route.targetId)].filter((value): value is string =>
            Boolean(value),
          ),
        );
      add({
        kind: 'agency',
        id: document.metadata.id,
        slug,
        path,
        digest: this.digest(source),
        document,
        unresolvedReferences: this.unresolved(refs, installedReferences),
        trustReviewRequired: true,
      });
    }

    for (const path of files.filter((value) => /^commands\/[^/]+\.md$/.test(value))) {
      const slug = path.slice('commands/'.length, -'.md'.length);
      const source = await this.filesystem.readText(root, path);
      const document = PortableCommandCodec.parse(source, slug);
      add({
        kind: 'command',
        id: document.id,
        slug,
        path,
        digest: this.digest(source),
        document,
        trustReviewRequired: true,
      });
    }

    for (const path of files.filter((value) => /^triggers\/[^/]+\.md$/.test(value))) {
      const slug = path.slice('triggers/'.length, -'.md'.length);
      const source = await this.filesystem.readText(root, path);
      const document = PortableTriggerCodec.parse(source, slug);
      add({
        kind: 'trigger',
        id: document.id,
        slug,
        path,
        digest: this.digest(source),
        document,
        trustReviewRequired: true,
      });
    }

    for (const path of files.filter((value) => /^evals\/proposals\/[^/]+\.md$/.test(value))) {
      const slug = path.slice('evals/proposals/'.length, -'.md'.length);
      const source = await this.filesystem.readText(root, path);
      const document = PortableEvalProposalCodec.parse(source, slug);
      add({
        kind: 'eval-proposal',
        id: document.id,
        slug,
        path,
        digest: this.digest(source),
        document,
        trustReviewRequired: true,
      });
    }
    return imports;
  }

  /**
   * File-first hydration: applies `.agents/` directly onto `baseSnapshot` with
   * `.agents/` as the sole source of truth (creates, updates, and removes
   * skills/agents/agencies to match disk).
   */
  async buildSnapshotFromDisk(
    root: string,
    baseSnapshot: ProjectSnapshot,
  ): Promise<{ snapshot: ProjectSnapshot; imports: PortableConfigurationImport[]; removedResources: Array<{ kind: string; ref: string }> }> {
    const imports = await this.inspect(root);
    const next = structuredClone(baseSnapshot);
    const diskKeys = new Set(imports.map((item) => `${item.kind}:${item.id.toLocaleLowerCase()}`));
    const removedResources: Array<{ kind: string; ref: string }> = [];

    for (const skill of baseSnapshot.harness.skills) {
      const id = stableId(skill.ref);
      if (!diskKeys.has(`skill:${id}`)) {
        removedResources.push({ kind: 'skill', ref: scopedRef('skill', id) });
        next.harness.skills = next.harness.skills.filter((item) => stableId(item.ref) !== id);
      }
    }
    const diskAgentByNormalizedName = new Map(
      imports
        .filter((item): item is Extract<PortableConfigurationImport, { kind: 'agent' }> => item.kind === 'agent')
        .map((item) => [item.document.metadata.name.trim().toLocaleLowerCase(), scopedRef('agent', item.id)]),
    );
    const remappedNativeAgentRefs = new Map<string, string>();
    const skippedNativeAgentRefs = new Set<string>();
    for (const agent of baseSnapshot.harness.agents) {
      const id = stableId(agent.ref);
      if (!diskKeys.has(`agent:${id}`)) {
        if (isNativeAgentIdentity(agent)) {
          const replacementRef = diskAgentByNormalizedName.get(agent.name.trim().toLocaleLowerCase());
          if (replacementRef) {
            remappedNativeAgentRefs.set(agent.ref, replacementRef);
          } else {
            skippedNativeAgentRefs.add(agent.ref);
          }
        } else {
          removedResources.push({ kind: 'agent', ref: scopedRef('agent', id) });
        }
        next.harness.agents = next.harness.agents.filter((item) => stableId(item.ref) !== id);
        next.meta.linkedAgentRefs = next.meta.linkedAgentRefs.filter((item) => stableId(item) !== id);
      }
    }
    if (remappedNativeAgentRefs.size > 0 || skippedNativeAgentRefs.size > 0) {
      const skippedConversationRefs = new Set<string>();
      next.conversations.items = next.conversations.items
        .filter((conversation) => {
          if (conversation.targetRef && skippedNativeAgentRefs.has(conversation.targetRef)) {
            skippedConversationRefs.add(conversation.ref);
            return false;
          }
          return true;
        })
        .map((conversation) => {
          const replacement = conversation.targetRef ? remappedNativeAgentRefs.get(conversation.targetRef) : undefined;
          return replacement ? { ...conversation, targetRef: replacement } : conversation;
        });
      if (skippedConversationRefs.size > 0) {
        next.tasks.traces = next.tasks.traces.filter((trace) => !trace.conversationRef || !skippedConversationRefs.has(trace.conversationRef));
      }
      next.triggers = next.triggers
        .filter(
          (trigger) =>
            (!trigger.agentRef || !skippedNativeAgentRefs.has(trigger.agentRef)) &&
            (!trigger.conversationRef || !skippedConversationRefs.has(trigger.conversationRef)),
        )
        .map((trigger) => {
          const replacement = trigger.agentRef ? remappedNativeAgentRefs.get(trigger.agentRef) : undefined;
          return replacement ? { ...trigger, agentRef: replacement } : trigger;
        });
      next.evalProposals = next.evalProposals
        .filter((improvement) => !improvement.targetRef || !skippedNativeAgentRefs.has(improvement.targetRef))
        .map((improvement) => {
          const replacement = improvement.targetRef ? remappedNativeAgentRefs.get(improvement.targetRef) : undefined;
          return replacement ? { ...improvement, targetRef: replacement } : improvement;
        });
    }
    for (const agency of baseSnapshot.harness.agencies) {
      const id = stableId(agency.ref);
      if (!diskKeys.has(`agency:${id}`)) {
        removedResources.push({ kind: 'agency', ref: scopedRef('agency', id) });
        next.harness.agencies = next.harness.agencies.filter((item) => stableId(item.ref) !== id);
        next.meta.linkedAgencyRefs = next.meta.linkedAgencyRefs.filter((item) => stableId(item) !== id);
      }
    }
    for (const command of baseSnapshot.harness.commands) {
      const id = stableId(command.ref);
      if (!diskKeys.has(`command:${id}`)) {
        removedResources.push({ kind: 'command', ref: scopedRef('command', id) });
        next.harness.commands = next.harness.commands.filter((item) => stableId(item.ref) !== id);
      }
    }
    for (const trigger of baseSnapshot.triggers) {
      const id = stableId(trigger.ref);
      if (!diskKeys.has(`trigger:${id}`)) {
        removedResources.push({ kind: 'trigger', ref: scopedRef('trigger', id) });
        next.triggers = next.triggers.filter((item) => stableId(item.ref) !== id);
      }
    }
    for (const improvement of baseSnapshot.evalProposals) {
      const id = stableId(improvement.ref);
      if (!diskKeys.has(`eval-proposal:${id}`)) {
        removedResources.push({ kind: 'eval-proposal', ref: scopedRef('eval-proposal', id) });
        next.evalProposals = next.evalProposals.filter((item) => stableId(item.ref) !== id);
      }
    }

    for (const value of imports) {
      this.applyImport(next, value);
    }

    return {
      snapshot: ProjectSnapshotSchema.parse(next),
      imports,
      removedResources,
    };
  }

  private applyImport(next: ProjectSnapshot, value: PortableConfigurationImport): void {
    if (value.kind === 'skill') {
      const current = next.harness.skills.find((item) => stableId(item.ref) === value.id.toLocaleLowerCase());
      const replacement = {
        ref: scopedRef('skill', value.id),
        name: value.metadata?.name ?? current?.name ?? value.slug,
        description: value.metadata?.description ?? current?.description ?? '',
        clonedFrom: value.metadata?.clonedFrom ?? current?.clonedFrom,
        files: value.files.map((file) => ({
          ...file,
          path: file.path.toLowerCase() === 'skill.md' ? 'SKILL.md' : file.path,
        })),
      };
      if (current) Object.assign(current, replacement);
      else next.harness.skills.push(replacement);
    } else if (value.kind === 'agent') {
      const current = next.harness.agents.find((item) => stableId(item.ref) === value.id.toLocaleLowerCase());
      const config = value.document.config;
      for (const requirement of config.builtinToolDependencies ?? []) {
        if (!next.harness.builtinToolRequirements) next.harness.builtinToolRequirements = [];
        if (!next.harness.builtinToolRequirements.some((item) => item.ref === requirement.ref)) next.harness.builtinToolRequirements.push(requirement);
      }
      for (const ref of config.toolRefs) {
        if (!ref.startsWith('tool:builtin/')) continue;
        const name = ref.slice('tool:builtin/'.length).trim();
        if (!name) continue;
        if (!next.harness.builtinToolRequirements) next.harness.builtinToolRequirements = [];
        if (!next.harness.builtinToolRequirements.some((item) => item.ref === ref)) {
          next.harness.builtinToolRequirements.push({ ref, name });
        }
      }
      for (const provider of config.providerDependencies ?? []) {
        const existing = next.harness.providers.find((item) => item.ref === provider.ref);
        if (existing) Object.assign(existing, provider);
        else next.harness.providers.push(provider);
      }
      for (const model of config.modelDefinitions ?? []) {
        const existing = next.harness.models.find((item) => item.ref === model.ref);
        if (existing) Object.assign(existing, model);
        else next.harness.models.push(model);
      }
      for (const requirement of config.modelDependencies ?? []) {
        if (!next.harness.modelRequirements) next.harness.modelRequirements = [];
        const existing = next.harness.modelRequirements.find((item) => item.ref === requirement.ref);
        if (existing && JSON.stringify(existing) !== JSON.stringify(requirement)) throw new Error(`Conflicting model requirement: ${requirement.ref}`);
        if (!existing) next.harness.modelRequirements.push(requirement);
      }
      for (const requirement of config.acpDependencies ?? []) {
        if (!next.harness.acpProviders) next.harness.acpProviders = [];
        if (!next.harness.acpProviders.some((item) => item.ref === requirement.ref)) next.harness.acpProviders.push(requirement);
      }
      const replacement = {
        ref: scopedRef('agent', value.id),
        name: value.document.metadata.name,
        description: value.document.metadata.description,
        type: config.agentType ?? current?.type ?? 'internal',
        cognitiveKind: config.cognitiveKind ?? current?.cognitiveKind ?? AgentCognitiveKind.SYSTEM_2,
        explorationConfig: config.explorationConfig ?? null,
        systemPrompt: value.document.systemPrompt,
        ...progressiveCapabilityModes(),
        toolUseMode: resolveAgentToolUseMode(config.toolUseMode),
        toolExecutionMode: config.toolExecutionMode,
        injectSkillMarkdown: config.injectSkillMarkdown,
        generativeUiEnabled: config.generativeUiEnabled,
        injectKnowledgeContext: config.injectKnowledgeContext,
        injectProjectMemory: config.injectProjectMemory,
        injectUserMemory: config.injectUserMemory,
        knowledgeLabRefs: config.knowledgeLabRefs,
        contextStrategy: config.contextStrategy,
        modelRef: config.modelRequirements[0] ?? null,
        generationModelRef: config.generationModelRef ?? null,
        temperature: config.generation.temperature,
        topP: config.generation.topP,
        presencePenalty: config.generation.presencePenalty,
        frequencyPenalty: config.generation.frequencyPenalty,
        reasoningEffort: config.generation.reasoningEffort,
        executionSequence: config.executionSequence as never[],
        decisionGraph: config.decisionGraph ?? null,
        actionSurface: config.actionSurface ?? null,
        toolPermissionRefs: config.toolRefs.filter((ref) => ref.startsWith('tool:')),
        advisorBindings: config.advisorBindings,
        mcpRefs: config.mcpRefs,
        skillRefs: config.skillRefs,
      };
      if (current) Object.assign(current, replacement);
      else next.harness.agents.push(replacement as never);
      if (!next.meta.linkedAgentRefs.includes(replacement.ref)) next.meta.linkedAgentRefs.push(replacement.ref);
    } else if (value.kind === 'agency') {
      const current = next.harness.agencies.find((item) => stableId(item.ref) === value.id.toLocaleLowerCase());
      const config = value.document.config;
      const replacement = {
        ref: scopedRef('agency', value.id),
        name: value.document.metadata.name,
        description: value.document.metadata.description,
        outputFormat: config.output.format,
        entryStepRef: config.entryStepId,
        ...(config.continuousLoop !== undefined ? { continuousLoop: config.continuousLoop } : {}),
        conversationProcessing: config.conversationProcessing ?? null,
        steps: config.steps.map((step) => ({
          ref: step.id,
          name: step.name,
          description: step.description,
          stepKind: step.kind,
          agentRef: step.agentRef,
          subAgencyRef: step.subAgencyRef,
          allowedNextStepRefs: step.allowedNextStepIds,
          maxRetries: step.maxRetries,
          stationConfig: step.stationConfig,
          curationStage: step.curationStage,
          parentRef: step.parentId,
        })),
      };
      if (current) Object.assign(current, replacement);
      else next.harness.agencies.push(replacement);
      if (!next.meta.linkedAgencyRefs.includes(replacement.ref)) next.meta.linkedAgencyRefs.push(replacement.ref);
    } else if (value.kind === 'command') {
      const { id: _id, ...snapshotCommand } = value.document;
      const current = next.harness.commands.find((item) => stableId(item.ref) === value.id.toLocaleLowerCase());
      if (current) Object.assign(current, snapshotCommand);
      else next.harness.commands.push(snapshotCommand);
    } else if (value.kind === 'trigger') {
      const { id: _id, ...snapshotTrigger } = value.document;
      const current = next.triggers.find((item) => stableId(item.ref) === value.id.toLocaleLowerCase());
      if (current) Object.assign(current, snapshotTrigger);
      else next.triggers.push(snapshotTrigger);
    } else if (value.kind === 'eval-proposal') {
      const { id: _id, ...snapshotImprovement } = value.document;
      const current = next.evalProposals.find((item) => stableId(item.ref) === value.id.toLocaleLowerCase());
      if (current) Object.assign(current, snapshotImprovement);
      else next.evalProposals.push(snapshotImprovement);
    }
  }

  private assertAgencyReferences(document: PortableAgencyDocument): void {
    const ids = new Set(document.config.steps.map((step) => step.id));
    if (ids.size !== document.config.steps.length) throw new Error('Agency contains duplicate step IDs');
    if (document.config.entryStepId && !ids.has(document.config.entryStepId)) throw new Error('Agency entry step does not exist');
    for (const step of document.config.steps) {
      for (const next of step.allowedNextStepIds) if (!ids.has(next)) throw new Error(`Agency step references missing next step: ${next}`);
      if (step.parentId && !ids.has(step.parentId)) throw new Error(`Agency step references missing parallel parent: ${step.parentId}`);
    }
  }

  private canonicalAgentSource(document: PortableAgentDocument): string {
    const config = document.config;
    return PortableAgentCodec.serialize({
      ...document,
      config: {
        ...config,
        ...(config.modelDefinitions
          ? {
              modelDefinitions: config.modelDefinitions.map((model) => ({
                ...model,
                ...(model.executionSequence
                  ? { executionSequence: model.executionSequence.map((entry) => (entry.ref ? { ...entry, id: portableBackendId(entry.ref) } : entry)) }
                  : {}),
              })),
            }
          : {}),
        executionSequence: config.executionSequence.map((entry) =>
          entry &&
          typeof entry === 'object' &&
          !Array.isArray(entry) &&
          'ref' in entry &&
          'id' in entry &&
          typeof entry.ref === 'string' &&
          typeof entry.id === 'string'
            ? { ...entry, id: portableBackendId(entry.ref) }
            : entry,
        ),
      },
    });
  }

  private unresolved(references: string[], installed: ReadonlySet<string>): string[] {
    return [...new Set(references.filter((reference) => !installed.has(reference)))].sort();
  }

  private digest(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }
}
