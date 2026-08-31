import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { registerTools } from '../register-tool';

export const AGENT_MIGRATION_WORKSPACE_TOOL_NAMES = ['discover_agent_migration_sources'] as const;

type MigrationKind = 'instructions' | 'agent' | 'skill' | 'plugin' | 'config';
type MigrationSource = 'codex' | 'claude' | 'gemini' | 'antigravity' | 'opencode' | 'cursor' | 'copilot' | 'windsurf' | 'cline' | 'agents';
type MigrationArtifact = {
  kind: MigrationKind;
  source: MigrationSource;
  scope: 'project' | 'global';
  name: string;
  path: string;
  files: Array<{ path: string; content: string; truncated: boolean }>;
};

const MAX_FILE_BYTES = 64 * 1024;
const MAX_TOTAL_BYTES = 512 * 1024;
const MAX_FILES = 200;
const SECRET_NAME = /(^|\/)(\.env(?:\..*)?|credentials?|secrets?|oauth|tokens?|sessions?|.*\.key|.*\.pem)$/i;
const TEXT_FILE = /\.(md|mdc|txt|json|jsonc|toml|ya?ml)$/i;

@Injectable()
export class AgentMigrationTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly projects: ProjectRepository,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'discover_agent_migration_sources',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Read-only discovery of portable agent instructions, agents, skills, plugin skills, and declarative configuration from the active project and known local agent directories. ' +
          'Use this before migrating Codex, Claude, Gemini/Antigravity, OpenCode, Cursor, Copilot, Windsurf, Cline, or Agent Skills resources into Lilka. ' +
          'The tool never imports resources itself and excludes credentials, sessions, environment files, binaries, and other secret-bearing files. ' +
          'After reviewing the result, use create_agent, create_skill, and attach_skill_to_agent to materialize only the resources the user requested.',
        parametersSchema: {
          type: 'object',
          properties: {
            includeGlobal: {
              type: 'boolean',
              description: 'Also inspect known directories under the current user home. Defaults to true.',
            },
          },
        },
        execute: async ({ includeGlobal = true, __activeProjectId }: { includeGlobal?: boolean; __activeProjectId?: string | null }) => {
          if (!__activeProjectId) throw new Error('Agent migration requires an active project');
          const project = await this.projects.findById(__activeProjectId);
          if (!project?.localFolderPath) throw new Error('The active project has no configured local folder');

          const projectRoot = await this.realDirectory(project.localFolderPath);
          const artifacts: MigrationArtifact[] = [];
          const budget = { bytes: 0, files: 0, omitted: 0 };
          await this.scanProject(projectRoot, artifacts, budget);
          if (includeGlobal) await this.scanGlobal(artifacts, budget);

          return {
            projectId: project.id,
            projectRoot,
            artifacts,
            summary: {
              total: artifacts.length,
              instructions: artifacts.filter((item) => item.kind === 'instructions').length,
              agents: artifacts.filter((item) => item.kind === 'agent').length,
              skills: artifacts.filter((item) => item.kind === 'skill').length,
              plugins: artifacts.filter((item) => item.kind === 'plugin').length,
              configs: artifacts.filter((item) => item.kind === 'config').length,
              filesRead: budget.files,
              omittedFiles: budget.omitted,
              truncated: budget.bytes >= MAX_TOTAL_BYTES || budget.files >= MAX_FILES,
            },
            safety: {
              readOnly: true,
              secretsExcluded: true,
              nextStep: 'Review provenance and conflicts, then create project-scoped Lilka agents and skills with the dedicated workspace tools.',
            },
          };
        },
      },
    ]);
  }

  private async scanProject(root: string, artifacts: MigrationArtifact[], budget: { bytes: number; files: number; omitted: number }): Promise<void> {
    const instructionFiles: Array<[MigrationSource, string]> = [
      ['codex', 'AGENTS.md'],
      ['claude', 'CLAUDE.md'],
      ['gemini', 'GEMINI.md'],
      ['copilot', '.github/copilot-instructions.md'],
      ['cursor', '.cursorrules'],
      ['windsurf', '.windsurfrules'],
      ['cline', '.clinerules'],
      ['opencode', 'opencode.json'],
      ['opencode', 'opencode.jsonc'],
    ];
    for (const [source, relative] of instructionFiles) {
      await this.addFileArtifact(root, relative, source, relative.startsWith('opencode.') ? 'config' : 'instructions', 'project', artifacts, budget);
    }

    const packageRoots: Array<[MigrationSource, MigrationKind, string]> = [
      ['agents', 'skill', '.agents/skills'],
      ['codex', 'skill', '.codex/skills'],
      ['claude', 'agent', '.claude/agents'],
      ['claude', 'skill', '.claude/skills'],
      ['gemini', 'skill', '.gemini/skills'],
      ['opencode', 'agent', '.opencode/agents'],
      ['opencode', 'skill', '.opencode/skills'],
      ['cursor', 'skill', '.cursor/skills'],
      ['cursor', 'instructions', '.cursor/rules'],
      ['windsurf', 'instructions', '.windsurf/rules'],
      ['cline', 'instructions', '.cline/rules'],
    ];
    for (const [source, kind, relative] of packageRoots) await this.addDirectoryArtifacts(root, relative, source, kind, 'project', artifacts, budget);
  }

  private async scanGlobal(artifacts: MigrationArtifact[], budget: { bytes: number; files: number; omitted: number }): Promise<void> {
    const home = os.homedir();
    const roots: Array<[MigrationSource, MigrationKind, string]> = [
      ['agents', 'skill', '.agents/skills'],
      ['codex', 'skill', '.codex/skills'],
      ['claude', 'skill', '.claude/skills'],
      ['gemini', 'skill', '.gemini/skills'],
      ['cursor', 'skill', '.cursor/skills'],
      ['windsurf', 'skill', '.windsurf/skills'],
      ['copilot', 'skill', '.copilot/skills'],
      ['cline', 'skill', '.cline/skills'],
      ['opencode', 'agent', '.config/opencode/agents'],
      ['opencode', 'skill', '.config/opencode/skills'],
    ];
    for (const [source, kind, relative] of roots) await this.addDirectoryArtifacts(home, relative, source, kind, 'global', artifacts, budget);
    await this.addNestedSkillArtifacts(home, '.claude/plugins/cache', 'claude', 'global', artifacts, budget);
    await this.addFileArtifact(home, '.config/opencode/AGENTS.md', 'opencode', 'instructions', 'global', artifacts, budget);
    await this.addFileArtifact(home, '.gemini/GEMINI.md', 'gemini', 'instructions', 'global', artifacts, budget);
  }

  private async addNestedSkillArtifacts(
    root: string,
    relative: string,
    source: MigrationSource,
    scope: 'project' | 'global',
    artifacts: MigrationArtifact[],
    budget: { bytes: number; files: number; omitted: number },
  ): Promise<void> {
    const base = path.resolve(root, relative);
    if (!this.within(root, base)) return;
    const walk = async (current: string, depth: number): Promise<void> => {
      if (depth > 6 || budget.files >= MAX_FILES || budget.bytes >= MAX_TOTAL_BYTES) return;
      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(current, { withFileTypes: true });
      } catch {
        return;
      }
      if (entries.some((entry) => entry.isFile() && entry.name.toLowerCase() === 'skill.md')) {
        const files = await this.readPackage(current, budget);
        if (files.length > 0) artifacts.push({ kind: 'plugin', source, scope, name: path.basename(current), path: current, files });
        return;
      }
      for (const entry of entries) {
        if (entry.isDirectory() && !entry.isSymbolicLink()) await walk(path.join(current, entry.name), depth + 1);
      }
    };
    await walk(base, 0);
  }

  private async addFileArtifact(
    root: string,
    relative: string,
    source: MigrationSource,
    kind: MigrationKind,
    scope: 'project' | 'global',
    artifacts: MigrationArtifact[],
    budget: { bytes: number; files: number; omitted: number },
  ): Promise<void> {
    const absolute = path.resolve(root, relative);
    if (!this.within(root, absolute)) return;
    const file = await this.readPortableFile(absolute, path.basename(relative), budget);
    if (!file) return;
    artifacts.push({
      kind,
      source,
      scope,
      name: path.basename(relative),
      path: absolute,
      files: [file],
    });
  }

  private async addDirectoryArtifacts(
    root: string,
    relative: string,
    source: MigrationSource,
    kind: MigrationKind,
    scope: 'project' | 'global',
    artifacts: MigrationArtifact[],
    budget: { bytes: number; files: number; omitted: number },
  ): Promise<void> {
    const base = path.resolve(root, relative);
    if (!this.within(root, base)) return;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(base, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (budget.files >= MAX_FILES || budget.bytes >= MAX_TOTAL_BYTES) break;
      const target = path.join(base, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isFile()) {
        const file = await this.readPortableFile(target, entry.name, budget);
        if (file)
          artifacts.push({
            kind,
            source,
            scope,
            name: path.basename(entry.name, path.extname(entry.name)),
            path: target,
            files: [file],
          });
        continue;
      }
      if (!entry.isDirectory()) continue;
      const files = await this.readPackage(target, budget);
      if (files.length === 0) continue;
      const inferredKind = kind === 'plugin' && files.some((file) => path.basename(file.path).toLowerCase() === 'skill.md') ? 'skill' : kind;
      artifacts.push({
        kind: inferredKind,
        source,
        scope,
        name: entry.name,
        path: target,
        files,
      });
    }
  }

  private async readPackage(directory: string, budget: { bytes: number; files: number; omitted: number }): Promise<MigrationArtifact['files']> {
    const files: MigrationArtifact['files'] = [];
    const walk = async (current: string, depth: number): Promise<void> => {
      if (depth > 4 || budget.files >= MAX_FILES || budget.bytes >= MAX_TOTAL_BYTES) return;
      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(current, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (budget.files >= MAX_FILES || budget.bytes >= MAX_TOTAL_BYTES) return;
        const absolute = path.join(current, entry.name);
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) await walk(absolute, depth + 1);
        else if (entry.isFile()) {
          const relative = path.relative(directory, absolute);
          const file = await this.readPortableFile(absolute, relative, budget);
          if (file) files.push(file);
        }
      }
    };
    await walk(directory, 0);
    return files;
  }

  private async readPortableFile(absolute: string, relative: string, budget: { bytes: number; files: number; omitted: number }) {
    if (SECRET_NAME.test(relative) || !TEXT_FILE.test(relative)) {
      budget.omitted++;
      return null;
    }
    try {
      const stat = await fs.promises.stat(absolute);
      if (!stat.isFile()) return null;
      const available = Math.min(MAX_FILE_BYTES, MAX_TOTAL_BYTES - budget.bytes);
      if (available <= 0 || budget.files >= MAX_FILES) return null;
      const handle = await fs.promises.open(absolute, 'r');
      try {
        const buffer = Buffer.alloc(Math.min(stat.size, available));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
        budget.bytes += bytesRead;
        budget.files++;
        return {
          path: relative,
          content: buffer.subarray(0, bytesRead).toString('utf8'),
          truncated: stat.size > bytesRead,
        };
      } finally {
        await handle.close();
      }
    } catch {
      return null;
    }
  }

  private async realDirectory(input: string): Promise<string> {
    const resolved = await fs.promises.realpath(input);
    const stat = await fs.promises.stat(resolved);
    if (!stat.isDirectory()) throw new Error('The configured project folder is not a directory');
    return resolved;
  }

  private within(root: string, target: string): boolean {
    const relative = path.relative(root, target);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  }
}
