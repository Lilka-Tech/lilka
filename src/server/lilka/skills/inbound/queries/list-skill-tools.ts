import { readdir, readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { DataSource } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { DOTAGENTS_DIR, DOTAGENTS_LAYOUT } from '@/server/shared/dotagents/dotagents-slug';
import { extractSkillToolSpecs, parseSkillToolYaml } from '@/server/shared/dotagents/dotagents-tool.schema';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { SkillFileEntity } from '../../domain/entities/skill-file.entity';
import type { SkillToolAdapterResponse } from '../dtos/skill.dto';

interface SkillToolScanRoot {
  scope: 'subproject' | 'project' | 'user';
  projectId: string | null;
  subprojectPath: string | null;
  agentsRoot: string;
}

const SCOPE_RANK: Record<'subproject' | 'project' | 'user', number> = {
  subproject: 0,
  project: 1,
  user: 2,
};

function dedupeKey(item: Pick<SkillToolAdapterResponse, 'scope' | 'projectId' | 'subprojectPath' | 'skillName' | 'name'>): string {
  return `${item.scope}:${item.projectId ?? 'user'}:${item.subprojectPath ?? ''}:${item.skillName.toLowerCase()}:${item.name.toLowerCase()}`;
}

async function scanRootSkillTools(root: SkillToolScanRoot): Promise<SkillToolAdapterResponse[]> {
  const skillsDir = join(root.agentsRoot, DOTAGENTS_LAYOUT.skillsDir);
  const entries = await readdir(skillsDir, { withFileTypes: true }).catch(() => []);
  const results: SkillToolAdapterResponse[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const yamlPath = join(skillsDir, entry.name, DOTAGENTS_LAYOUT.skillToolFile);
    const rawYaml = await readFile(yamlPath, 'utf8').catch(() => null);
    if (!rawYaml?.trim()) continue;
    try {
      const parsed = parseSkillToolYaml(rawYaml);
      const specs = extractSkillToolSpecs(parsed);
      for (const spec of specs) {
        const relativePath = root.subprojectPath
          ? `${root.subprojectPath}/${DOTAGENTS_DIR}/${DOTAGENTS_LAYOUT.skillsDir}/${entry.name}/${DOTAGENTS_LAYOUT.skillToolFile}`
          : `${DOTAGENTS_DIR}/${DOTAGENTS_LAYOUT.skillsDir}/${entry.name}/${DOTAGENTS_LAYOUT.skillToolFile}`;
        results.push({
          id: `${root.scope}:${root.projectId ?? 'user'}:${root.subprojectPath ?? ''}:${entry.name}:${spec.name}`,
          name: spec.name,
          description: spec.description,
          skillId: null,
          skillName: entry.name,
          script: spec.script ?? null,
          runner: spec.runner,
          kind: spec.kind,
          scope: root.scope,
          projectId: root.projectId,
          subprojectPath: root.subprojectPath,
          relativePath,
          tags: spec.tags,
          requiresApproval: spec.requires_approval,
          rawYaml,
        });
      }
    } catch {
      // Skip invalid tool.yaml files gracefully when browsing the catalog.
    }
  }

  return results;
}

export async function listSkillToolAdapters(dataSource: DataSource): Promise<SkillToolAdapterResponse[]> {
  const byKey = new Map<string, SkillToolAdapterResponse>();

  // 1. Database-backed skill tool.yaml files (includes skillId for deep-linking)
  const dbFiles = await dataSource
    .getRepository(SkillFileEntity)
    .createQueryBuilder('file')
    .innerJoinAndSelect('file.skill', 'skill')
    .where('LOWER(file.path) = :path', { path: DOTAGENTS_LAYOUT.skillToolFile })
    .getMany()
    .catch(() => []);

  for (const file of dbFiles) {
    if (!file.content?.trim() || !file.skill) continue;
    try {
      const parsed = parseSkillToolYaml(file.content);
      const specs = extractSkillToolSpecs(parsed);
      const projectId = file.skill.originProjectId ?? null;
      const scope: 'project' | 'user' = projectId ? 'project' : 'user';
      for (const spec of specs) {
        const item: SkillToolAdapterResponse = {
          id: `db:${file.skill.id}:${spec.name}`,
          name: spec.name,
          description: spec.description,
          skillId: file.skill.id,
          skillName: file.skill.name,
          script: spec.script ?? null,
          runner: spec.runner,
          kind: spec.kind,
          scope,
          projectId,
          subprojectPath: null,
          relativePath: `${DOTAGENTS_DIR}/${DOTAGENTS_LAYOUT.skillsDir}/${file.skill.name}/${DOTAGENTS_LAYOUT.skillToolFile}`,
          tags: spec.tags,
          requiresApproval: spec.requires_approval,
          rawYaml: file.content,
        };
        byKey.set(dedupeKey(item), item);
      }
    } catch {
      // Skip malformed YAML entries.
    }
  }

  // 2. Filesystem .agents/skills/*/tool.yaml across subprojects > projects > user
  const projects = await dataSource
    .getRepository(ProjectEntity)
    .find()
    .catch(() => [] as ProjectEntity[]);

  const scanRoots: SkillToolScanRoot[] = [];
  for (const project of projects) {
    const workspace = project.localFolderPath?.trim();
    if (workspace && isAbsolute(workspace)) {
      for (const subproject of project.subprojects ?? []) {
        const candidate = resolve(workspace, subproject.path);
        const rel = relative(resolve(workspace), candidate);
        if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue;
        scanRoots.push({
          scope: 'subproject',
          projectId: project.id,
          subprojectPath: subproject.path,
          agentsRoot: join(candidate, DOTAGENTS_DIR),
        });
      }
    }
    const dedicated = project.harnessRepositoryPath?.trim();
    const projectAgentsRoot = dedicated || (workspace ? join(workspace, DOTAGENTS_DIR) : null);
    if (projectAgentsRoot) {
      scanRoots.push({
        scope: 'project',
        projectId: project.id,
        subprojectPath: null,
        agentsRoot: projectAgentsRoot,
      });
    }
  }
  scanRoots.push({
    scope: 'user',
    projectId: null,
    subprojectPath: null,
    agentsRoot: resolveDotAgentsUserRoot(),
  });

  const scannedGroups = await Promise.all(scanRoots.map((root) => scanRootSkillTools(root)));
  for (const group of scannedGroups) {
    for (const item of group) {
      const key = dedupeKey(item);
      if (!byKey.has(key)) {
        byKey.set(key, item);
      }
    }
  }

  return [...byKey.values()].sort((a, b) => {
    const rankDiff = SCOPE_RANK[a.scope] - SCOPE_RANK[b.scope];
    if (rankDiff !== 0) return rankDiff;
    return a.name.localeCompare(b.name);
  });
}
