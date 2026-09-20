import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type z } from 'zod';
import { canonicalizePortableCognitivePolicy, portableBackendId, portableCognitiveEngines } from '@/server/shared/portable/cognitive-policy.schema';
import { SkillSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import { PortableFilesystem } from '../portable/portable-filesystem.service';
import {
  PortableAgencyCodec,
  type PortableAgencyDocument,
  PortableAgentCodec,
  type PortableAgentDocument,
  PortableGuideCodec,
  type PortableGuideDocument,
} from './portable-resource.codecs';
import { withStablePortableSkills } from './portable-skill-publication';

export type PortableConfigurationImport =
  | { kind: 'instructions'; id: 'project-instructions'; path: 'agents.md'; digest: string; content: string; trustReviewRequired: false }
  | {
      kind: 'skill';
      id: string;
      path: string;
      digest: string;
      files: Array<{ path: string; content: string }>;
      metadata?: { name: string; description: string; clonedFrom?: z.infer<typeof SkillSnapshotSchema>['clonedFrom'] };
      trustReviewRequired: true;
    }
  | { kind: 'guide'; id: string; typeSlug: string; path: string; digest: string; document: PortableGuideDocument; trustReviewRequired: false }
  | { kind: 'agent'; id: string; path: string; digest: string; document: PortableAgentDocument; unresolvedReferences: string[]; trustReviewRequired: true }
  | { kind: 'agency'; id: string; path: string; digest: string; document: PortableAgencyDocument; unresolvedReferences: string[]; trustReviewRequired: true };

@Injectable()
export class PortableConfigurationImportService {
  constructor(private readonly filesystem: PortableFilesystem) {}

  async inspect(root: string, installedReferences: ReadonlySet<string> = new Set()): Promise<PortableConfigurationImport[]> {
    return withStablePortableSkills(root, this.filesystem, () => this.inspectStable(root, installedReferences));
  }

  private async inspectStable(root: string, installedReferences: ReadonlySet<string>): Promise<PortableConfigurationImport[]> {
    const trees = await Promise.all(
      ['skills', 'guides', 'lilka-agents', 'agencies'].map((directory) =>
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

    const hasInstructions = await this.filesystem
      .stat(root, 'agents.md')
      .then((value) => value.isFile())
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      });
    if (hasInstructions) {
      const content = await this.filesystem.readText(root, 'agents.md');
      add({ kind: 'instructions', id: 'project-instructions', path: 'agents.md', digest: this.digest(content), content, trustReviewRequired: false });
    }

    const skillFiles = files.filter((path) => /^skills\/[^/]+\/.+/.test(path));
    for (const id of [...new Set(skillFiles.map((path) => path.split('/')[1]))].sort()) {
      const packageFiles = skillFiles.filter((path) => path.startsWith(`skills/${id}/`));
      if (!packageFiles.some((path) => path.toLocaleLowerCase() === `skills/${id}/skill.md`)) throw new Error(`Portable Skill ${id} has no skill.md`);
      const contents = await Promise.all(
        packageFiles.map(async (path) => ({ path: path.slice(`skills/${id}/`.length), content: await this.filesystem.readText(root, path) })),
      );
      const metadataFile = contents.find((file) => file.path === '.lilka-skill.json');
      add({
        kind: 'skill',
        id,
        path: `skills/${id}`,
        digest: this.digest(contents.map((file) => `${file.path}\0${file.content}`).join('\0')),
        files: contents,
        ...(metadataFile
          ? { metadata: SkillSnapshotSchema.pick({ name: true, description: true, clonedFrom: true }).parse(JSON.parse(metadataFile.content)) }
          : {}),
        trustReviewRequired: true,
      });
    }

    for (const path of files.filter((value) => /^guides\/[^/]+\/[^/]+\.md$/.test(value) && !value.endsWith('/_type.md'))) {
      const [, typeSlug, name] = path.split('/');
      const source = await this.filesystem.readText(root, path);
      const document = PortableGuideCodec.parse(source);
      add({ kind: 'guide', id: document.metadata.id || name.slice(0, -3), typeSlug, path, digest: this.digest(source), document, trustReviewRequired: false });
    }

    for (const path of files.filter((value) => /^lilka-agents\/[^/]+\/agent\.md$/.test(value))) {
      const source = await this.filesystem.readText(root, path);
      const document = PortableAgentCodec.parse(source);
      const refs = [
        ...document.config.backendRequirements,
        ...document.config.modelRequirements,
        ...document.config.skillRefs,
        ...document.config.mcpRefs,
        ...document.config.toolRefs,
        ...(document.config.advisorBindings ?? []).map((binding) => binding.agentRef),
        ...(document.config.decisionModelRef ? [document.config.decisionModelRef] : []),
        ...portableCognitiveEngines(document.config.cognitivePolicy).map((engine) => engine.ref),
        ...(document.config.decisionRequirements ?? []).map((requirement) => requirement.ref),
      ];
      add({
        kind: 'agent',
        id: document.metadata.id,
        path,
        // Earlier documents carried installation-local IDs next to stable refs.
        // Compare their portable meaning so those aliases cannot create conflicts.
        digest: this.digest(this.canonicalAgentSource(document)),
        document,
        unresolvedReferences: this.unresolved(refs, installedReferences),
        trustReviewRequired: true,
      });
    }

    for (const path of files.filter((value) => /^agencies\/[^/]+\/agency\.md$/.test(value))) {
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
        path,
        digest: this.digest(source),
        document,
        unresolvedReferences: this.unresolved(refs, installedReferences),
        trustReviewRequired: true,
      });
    }
    return imports;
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
        ...(config.cognitivePolicy ? { cognitivePolicy: canonicalizePortableCognitivePolicy(config.cognitivePolicy) } : {}),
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
