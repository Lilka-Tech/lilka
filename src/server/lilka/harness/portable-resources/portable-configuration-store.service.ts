import { Injectable } from '@nestjs/common';
import { snapshotExecutionBackendRef } from '@/server/shared/schemas/project-snapshot.schema';
import { PortableFilesystem } from '../portable/portable-filesystem.service';
import { type PortableInvestigativeMemory, PortableInvestigativeMemoryCodec } from './portable-investigative-memory.codec';
import { PortableAgencyCodec, type PortableAgencyDocument, PortableAgentCodec, type PortableAgentDocument } from './portable-resource.codecs';
import { PortableResourcePaths } from './portable-resource.paths';
import { publishPortableSkill, withStablePortableSkills } from './portable-skill-publication';

export type PortableSkillPackage = {
  id: string;
  files: Array<{ path: string; content: string }>;
  metadata?: { name: string; description: string; clonedFrom?: unknown };
};

@Injectable()
export class PortableConfigurationStore {
  constructor(private readonly filesystem: PortableFilesystem) {}

  async writeSkill(root: string, value: PortableSkillPackage): Promise<void> {
    const paths = new Set<string>();
    const directory = `skills/${this.segment(value.id)}`;
    const files: PortableSkillPackage['files'] = [];
    for (const file of value.files) {
      const relative = this.skillFilePath(value.id, file.path);
      const folded = relative.toLocaleLowerCase();
      if (paths.has(folded)) throw new Error(`Case-insensitive Skill path collision: ${file.path}`);
      paths.add(folded);
      if (!this.isText(file.content)) throw new Error(`Skill file is not text: ${file.path}`);
      files.push({ path: relative.slice(directory.length + 1), content: file.content.replaceAll('\r\n', '\n') });
    }
    if (![...paths].some((path) => path.endsWith('/skill.md'))) throw new Error('Portable Skill requires skill.md');
    if (value.metadata) files.push({ path: '.lilka-skill.json', content: `${JSON.stringify(value.metadata)}\n` });
    await publishPortableSkill(root, this.filesystem, directory, files);
  }

  async readSkill(root: string, id: string): Promise<PortableSkillPackage> {
    return withStablePortableSkills(root, this.filesystem, () => this.readStableSkill(root, id));
  }

  private async readStableSkill(root: string, id: string): Promise<PortableSkillPackage> {
    const directory = `skills/${this.segment(id)}`;
    const files = await this.filesystem.list(root, directory);
    const output: PortableSkillPackage = { id: this.segment(id), files: [] };
    for (const path of files.filter((path) => !path.endsWith('/.lilka-skill.json')))
      output.files.push({
        path: path.slice(directory.length + 1),
        content: await this.filesystem.readText(root, path),
      });
    if (!output.files.some((file) => file.path.toLocaleLowerCase() === 'skill.md')) throw new Error('Portable Skill requires skill.md');
    return output;
  }

  async renameSkill(root: string, fromId: string, toId: string): Promise<void> {
    await withStablePortableSkills(root, this.filesystem, () => this.filesystem.rename(root, `skills/${this.segment(fromId)}`, `skills/${this.segment(toId)}`));
  }

  writeAgent(root: string, document: PortableAgentDocument): Promise<void> {
    return this.filesystem.writeTextAtomic(root, PortableResourcePaths.agent(document.metadata.id), PortableAgentCodec.serialize(document));
  }

  async readAgent(root: string, id: string): Promise<PortableAgentDocument> {
    return PortableAgentCodec.parse(await this.filesystem.readText(root, PortableResourcePaths.agent(id)));
  }

  writeAgency(root: string, document: PortableAgencyDocument): Promise<void> {
    this.assertAgencyTopology(document);
    return this.filesystem.writeTextAtomic(root, PortableResourcePaths.agency(document.metadata.id), PortableAgencyCodec.serialize(document));
  }

  async readAgency(root: string, id: string): Promise<PortableAgencyDocument> {
    const document = PortableAgencyCodec.parse(await this.filesystem.readText(root, PortableResourcePaths.agency(id)));
    this.assertAgencyTopology(document);
    return document;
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
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const edges = new Map(document.config.steps.map((step) => [step.id, step.allowedNextStepIds]));
    const visit = (id: string) => {
      if (visiting.has(id)) throw new Error('Agency routing contains a cycle');
      if (visited.has(id)) return;
      visiting.add(id);
      for (const next of edges.get(id) ?? []) visit(next);
      visiting.delete(id);
      visited.add(id);
    };
    for (const id of ids) visit(id);
  }

  private skillFilePath(id: string, filePath: string): string {
    const normalized = filePath.replaceAll('\\', '/').toLocaleLowerCase() === 'skill.md' ? 'skill.md' : filePath.replaceAll('\\', '/');
    if (!normalized || normalized.startsWith('/') || normalized.split('/').some((part) => !part || part === '..'))
      throw new Error(`Unsafe Skill path: ${filePath}`);
    return `skills/${this.segment(id)}/${normalized}`;
  }

  private segment(value: string): string {
    const normalized = value.trim().toLocaleLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized)) throw new Error(`Unsafe portable resource ID: ${value}`);
    return normalized;
  }

  private isText(value: string): boolean {
    return !value.includes('\0');
  }
}
