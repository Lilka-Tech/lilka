import { Injectable } from '@nestjs/common';
import { parseFrontmatterMarkdown, serializeFrontmatterMarkdown, toDotAgentsSlug } from '@/server/shared/dotagents';
import { snapshotExecutionBackendRef } from '@/server/shared/schemas/project-snapshot.schema';
import { PortableFilesystem } from '../portable/portable-filesystem.service';
import { PortableCommandCodec, PortableEvalProposalCodec, PortableTriggerCodec } from './portable-harness-extras.codecs';
import { type PortableInvestigativeMemory, PortableInvestigativeMemoryCodec } from './portable-investigative-memory.codec';
import { PortableAgencyCodec, type PortableAgencyDocument, PortableAgentCodec, type PortableAgentDocument } from './portable-resource.codecs';
import { PortableResourcePaths } from './portable-resource.paths';

export type PortableSkillPackage = {
  id: string;
  slug?: string;
  files: Array<{ path: string; content: string }>;
  metadata?: { name: string; description: string; clonedFrom?: unknown };
};

function mergeSkillFrontmatter(content: string, metadata?: { id?: string; name?: string; description?: string; clonedFrom?: unknown }): string {
  if (!metadata) return content;
  const { frontmatter, body } = parseFrontmatterMarkdown(content);
  const next: Record<string, unknown> = { ...frontmatter };
  if (metadata.id && !next.id) next.id = metadata.id;
  if (metadata.name) next.name = metadata.name;
  if (metadata.description) next.description = metadata.description;
  if (metadata.clonedFrom !== undefined && metadata.clonedFrom !== null) next.cloned_from = metadata.clonedFrom;
  return serializeFrontmatterMarkdown(next, body, { existingSource: content });
}

/**
 * Direct file-first store for `.agents/` resources (skills, agents, agencies,
 * and memory). Writes clean Markdown + YAML frontmatter atomically without
 * `.lilka-*` manifests, sidecar JSON files, or OS lockfiles.
 */
@Injectable()
export class PortableConfigurationStore {
  constructor(private readonly filesystem: PortableFilesystem) {}

  async writeSkill(root: string, value: PortableSkillPackage): Promise<string> {
    const slug = this.segment(value.slug ?? toDotAgentsSlug(value.metadata?.name || value.id, 80, value.id));
    const directory = `skills/${slug}`;
    const paths = new Set<string>();
    const files: Array<{ path: string; content: string }> = [];
    for (const file of value.files) {
      const relative = this.skillFilePath(slug, file.path);
      const folded = relative.toLocaleLowerCase();
      if (paths.has(folded)) throw new Error(`Case-insensitive Skill path collision: ${file.path}`);
      paths.add(folded);
      if (!this.isText(file.content)) throw new Error(`Skill file is not text: ${file.path}`);
      const normalizedContent = file.content.replaceAll('\r\n', '\n');
      const isSkillMd = relative.slice(directory.length + 1).toLocaleLowerCase() === 'skill.md';
      files.push({
        path: relative.slice(directory.length + 1),
        content: isSkillMd ? mergeSkillFrontmatter(normalizedContent, value.metadata ? { id: value.id, ...value.metadata } : undefined) : normalizedContent,
      });
    }
    if (![...paths].some((path) => path.endsWith('/skill.md'))) throw new Error('Portable Skill requires skill.md');

    const existing = await this.filesystem.list(root, directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const nextPaths = new Set(files.map((file) => `${directory}/${file.path}`));
    for (const file of files) {
      await this.filesystem.writeTextAtomic(root, `${directory}/${file.path}`, file.content);
    }
    for (const stale of existing) {
      if (!nextPaths.has(stale)) await this.filesystem.remove(root, stale);
    }
    return directory;
  }

  async readSkill(root: string, slugOrId: string): Promise<PortableSkillPackage> {
    const slug = this.segment(slugOrId);
    const directory = `skills/${slug}`;
    const files = await this.filesystem.list(root, directory);
    const output: PortableSkillPackage = { id: slug, slug, files: [] };
    for (const path of files) {
      output.files.push({
        path: path.slice(directory.length + 1),
        content: await this.filesystem.readText(root, path),
      });
    }
    const skillMd = output.files.find((file) => file.path.toLocaleLowerCase() === 'skill.md');
    if (!skillMd) throw new Error('Portable Skill requires skill.md');
    const { frontmatter } = parseFrontmatterMarkdown(skillMd.content);
    if (typeof frontmatter.id === 'string' && frontmatter.id.trim()) output.id = frontmatter.id.trim();
    if (typeof frontmatter.name === 'string' && frontmatter.name.trim()) {
      output.metadata = {
        name: frontmatter.name.trim(),
        description: typeof frontmatter.description === 'string' ? frontmatter.description : '',
        ...(frontmatter.cloned_from !== undefined ? { clonedFrom: frontmatter.cloned_from } : {}),
      };
    }
    return output;
  }

  async renameSkill(root: string, fromSlug: string, toSlug: string): Promise<void> {
    await this.filesystem.rename(root, `skills/${this.segment(fromSlug)}`, `skills/${this.segment(toSlug)}`);
  }

  async writeAgent(root: string, document: PortableAgentDocument, slug?: string): Promise<string> {
    const folder = this.segment(slug ?? toDotAgentsSlug(document.metadata.name, 80, document.metadata.id));
    const path = PortableResourcePaths.agent(folder);
    await this.filesystem.writeTextAtomic(root, path, PortableAgentCodec.serialize(document));
    return path;
  }

  async readAgent(root: string, slug: string): Promise<PortableAgentDocument> {
    return PortableAgentCodec.parse(await this.filesystem.readText(root, PortableResourcePaths.agent(slug)));
  }

  async writeLine(root: string, document: PortableAgencyDocument, slug?: string): Promise<string> {
    this.assertAgencyTopology(document);
    const folder = this.segment(slug ?? toDotAgentsSlug(document.metadata.name, 80, document.metadata.id));
    const path = PortableResourcePaths.line(folder);
    await this.filesystem.writeTextAtomic(root, path, PortableAgencyCodec.serialize(document));
    return path;
  }

  async readLine(root: string, slug: string): Promise<PortableAgencyDocument> {
    const document = PortableAgencyCodec.parse(await this.filesystem.readText(root, PortableResourcePaths.line(slug)));
    this.assertAgencyTopology(document);
    return document;
  }

  async writeCommand(root: string, document: Parameters<typeof PortableCommandCodec.serialize>[0], slug?: string): Promise<string> {
    const fileSlug = this.segment(slug ?? toDotAgentsSlug(document.name, 80, document.ref));
    const path = PortableResourcePaths.command(fileSlug);
    await this.filesystem.writeTextAtomic(root, path, PortableCommandCodec.serialize(document));
    return path;
  }

  async writeTrigger(root: string, document: Parameters<typeof PortableTriggerCodec.serialize>[0], slug?: string): Promise<string> {
    const fileSlug = this.segment(slug ?? toDotAgentsSlug(document.name || document.type, 80, document.ref));
    const path = PortableResourcePaths.trigger(fileSlug);
    await this.filesystem.writeTextAtomic(root, path, PortableTriggerCodec.serialize(document));
    return path;
  }

  async writeEvalProposal(root: string, document: Parameters<typeof PortableEvalProposalCodec.serialize>[0], slug?: string): Promise<string> {
    const fileSlug = this.segment(slug ?? toDotAgentsSlug(document.title, 80, document.ref));
    const path = PortableResourcePaths.evalProposal(fileSlug);
    await this.filesystem.writeTextAtomic(root, path, PortableEvalProposalCodec.serialize(document));
    return path;
  }

  unresolvedReferences(document: PortableAgentDocument | PortableAgencyDocument, installed: ReadonlySet<string>): string[] {
    const refs =
      'systemPrompt' in document
        ? [
            ...document.config.backendRequirements,
            ...document.config.modelRequirements,
            ...(document.config.generationModelRef ? [document.config.generationModelRef] : []),
            ...(document.config.modelDefinitions ?? []).flatMap((model) => (model.executionSequence ?? []).map(snapshotExecutionBackendRef)),
            ...document.config.skillRefs,
            ...document.config.mcpRefs,
            ...document.config.toolRefs,
          ]
        : document.config.steps.flatMap((step) => [step.agentRef, step.subAgencyRef].filter((value): value is string => Boolean(value)));
    const embedded = new Set('systemPrompt' in document ? (document.config.modelDefinitions?.map((model) => model.ref) ?? []) : []);
    return [...new Set(refs.filter((ref) => !installed.has(ref) && !embedded.has(ref)))].sort();
  }

  writeInvestigativeMemory(root: string, document: PortableInvestigativeMemory): Promise<void> {
    return this.filesystem.writeTextAtomic(
      root,
      PortableResourcePaths.investigativeMemory(document.metadata.id),
      PortableInvestigativeMemoryCodec.serialize(document),
    );
  }

  async readInvestigativeMemory(root: string, id: string): Promise<PortableInvestigativeMemory> {
    return PortableInvestigativeMemoryCodec.parse(await this.filesystem.readText(root, PortableResourcePaths.investigativeMemory(id)));
  }

  private assertAgencyTopology(document: PortableAgencyDocument): void {
    const ids = new Set(document.config.steps.map((step) => step.id));
    if (ids.size !== document.config.steps.length) throw new Error('Agency contains duplicate step IDs');
    if (document.config.entryStepId && !ids.has(document.config.entryStepId)) throw new Error('Agency entry step does not exist');
    for (const step of document.config.steps) {
      for (const next of step.allowedNextStepIds) if (!ids.has(next)) throw new Error(`Agency step references missing next step: ${next}`);
      if (step.parentId && !ids.has(step.parentId)) throw new Error(`Agency step references missing parallel parent: ${step.parentId}`);
    }
    const stepById = new Map(document.config.steps.map((step) => [step.id, step]));
    const edges = new Map(document.config.steps.map((step) => [step.id, step.allowedNextStepIds]));
    const stack: string[] = [];
    const inStack = new Set<string>();
    const visited = new Set<string>();
    const visit = (id: string) => {
      if (inStack.has(id)) {
        const cycleStart = stack.indexOf(id);
        const cycleNodes = stack.slice(cycleStart);
        // Bounded quality-gate feedback loops are valid cyclic topologies; reject only non-gate loops.
        const hasQualityGate = cycleNodes.some((nodeId) => {
          const step = stepById.get(nodeId);
          return step?.kind === 'quality_gate' || Boolean(step?.qualityGate);
        });
        if (!hasQualityGate) {
          throw new Error('Agency routing contains a cycle');
        }
        return;
      }
      if (visited.has(id)) return;
      inStack.add(id);
      stack.push(id);
      for (const next of edges.get(id) ?? []) visit(next);
      stack.pop();
      inStack.delete(id);
      visited.add(id);
    };
    for (const id of ids) visit(id);
  }

  private skillFilePath(slug: string, filePath: string): string {
    const normalized = filePath.replaceAll('\\', '/').toLocaleLowerCase() === 'skill.md' ? 'skill.md' : filePath.replaceAll('\\', '/');
    if (!normalized || normalized.startsWith('/') || normalized.split('/').some((part) => !part || part === '..'))
      throw new Error(`Unsafe Skill path: ${filePath}`);
    return `skills/${this.segment(slug)}/${normalized}`;
  }

  private segment(value: string): string {
    const normalized = value.trim().toLocaleLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*(?:_[0-9]+)?$/.test(normalized)) throw new Error(`Unsafe portable resource ID: ${value}`);
    return normalized;
  }

  private isText(value: string): boolean {
    return !value.includes('\0');
  }
}
