import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { DOTAGENTS_DIR, DOTAGENTS_LAYOUT, isValidDotAgentsSlug, toDotAgentsSlug } from '@/server/shared/dotagents';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { type EvalCaseDefinition, EvalCaseSchema, type EvalSuiteDefinition, EvalSuiteSchema, type LoadedEvalSuite } from '../eval-suite.types';
import { PortableEvalSuiteCodec } from './portable-eval-suite.codec';

async function listFilesRecursive(root: string, base = root): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFilesRecursive(fullPath, base)));
    } else if (entry.isFile()) {
      files.push(relative(base, fullPath).replaceAll('\\', '/'));
    }
  }
  return files;
}

@Injectable()
export class DotAgentsEvalSuiteStoreService {
  constructor(@Optional() @InjectDataSource() private readonly dataSource?: DataSource) {}

  async resolveSuitesRoot(scope: 'project' | 'user', projectId?: string | null, explicitRoot?: string): Promise<string> {
    if (explicitRoot) return resolve(explicitRoot, DOTAGENTS_LAYOUT.evalSuitesDir);
    if (scope === 'user') return join(resolveDotAgentsUserRoot(), DOTAGENTS_LAYOUT.evalSuitesDir);
    if (!projectId) throw new BadRequestException('projectId is required for project-scoped eval suites');
    const project = this.dataSource ? await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as never }) : null;
    if (!project?.localFolderPath) {
      throw new BadRequestException(`Project ${projectId} does not have a local folder configured for .agents/evals/suites`);
    }
    return join(resolve(project.localFolderPath), DOTAGENTS_DIR, DOTAGENTS_LAYOUT.evalSuitesDir);
  }

  async resolveSignalsRoot(scope: 'project' | 'user', projectId?: string | null, explicitRoot?: string): Promise<string> {
    if (explicitRoot) return resolve(explicitRoot, DOTAGENTS_LAYOUT.evalSignalsDir);
    if (scope === 'user') return join(resolveDotAgentsUserRoot(), DOTAGENTS_LAYOUT.evalSignalsDir);
    if (!projectId) throw new BadRequestException('projectId is required for project-scoped eval signals');
    const project = this.dataSource ? await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as never }) : null;
    if (!project?.localFolderPath) return '';
    return join(resolve(project.localFolderPath), DOTAGENTS_DIR, DOTAGENTS_LAYOUT.evalSignalsDir);
  }

  async listSuites(input: {
    projectId?: string | null;
    scope?: 'project' | 'user' | 'all';
    projectAgentsRoot?: string;
    userAgentsRoot?: string;
  }): Promise<LoadedEvalSuite[]> {
    const roots = await this.collectSuiteRoots(input);
    const loaded: LoadedEvalSuite[] = [];
    const seenProjectSlugs = new Set<string>();
    for (const entry of roots) {
      const suites = await this.loadSuitesFromRoot(entry.scope, entry.root, seenProjectSlugs);
      loaded.push(...suites);
    }
    return loaded;
  }

  private async collectSuiteRoots(input: {
    projectId?: string | null;
    scope?: 'project' | 'user' | 'all';
    projectAgentsRoot?: string;
    userAgentsRoot?: string;
  }): Promise<Array<{ scope: 'project' | 'user'; root: string }>> {
    const requestedScope = input.scope ?? (input.projectId || input.projectAgentsRoot ? 'all' : 'user');
    const roots: Array<{ scope: 'project' | 'user'; root: string }> = [];
    if ((requestedScope === 'project' || requestedScope === 'all') && (input.projectId || input.projectAgentsRoot)) {
      try {
        roots.push({ scope: 'project', root: await this.resolveSuitesRoot('project', input.projectId, input.projectAgentsRoot) });
      } catch {
        if (requestedScope === 'project') return [];
      }
    }
    if (requestedScope === 'user' || requestedScope === 'all') {
      roots.push({ scope: 'user', root: await this.resolveSuitesRoot('user', null, input.userAgentsRoot) });
    }
    return roots;
  }

  private async loadSuitesFromRoot(scope: 'project' | 'user', root: string, seenProjectSlugs: Set<string>): Promise<LoadedEvalSuite[]> {
    const loaded: LoadedEvalSuite[] = [];
    const dirs = await readdir(root, { withFileTypes: true }).catch(() => []);
    for (const dir of dirs.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!dir.isDirectory() || dir.name.startsWith('.') || !isValidDotAgentsSlug(dir.name, { allowCollisionSuffix: true })) continue;
      if (scope === 'user' && seenProjectSlugs.has(dir.name)) continue;
      const suite = await this.readSuiteFromDir(scope, dir.name, join(root, dir.name));
      if (!suite) continue;
      if (scope === 'project') seenProjectSlugs.add(dir.name);
      loaded.push(suite);
    }
    return loaded;
  }

  async readSuite(input: {
    slug: string;
    scope?: 'project' | 'user';
    projectId?: string | null;
    projectAgentsRoot?: string;
    userAgentsRoot?: string;
  }): Promise<LoadedEvalSuite> {
    const slug = toDotAgentsSlug(input.slug, 80, '');
    if (!slug) throw new BadRequestException('Invalid eval suite slug');

    const scopes: Array<'project' | 'user'> = input.scope ? [input.scope] : input.projectId || input.projectAgentsRoot ? ['project', 'user'] : ['user'];

    for (const scope of scopes) {
      try {
        const root = await this.resolveSuitesRoot(scope, input.projectId, scope === 'project' ? input.projectAgentsRoot : input.userAgentsRoot);
        const found = await this.readSuiteFromDir(scope, slug, join(root, slug));
        if (found) return found;
      } catch {
        // continue to fallback scope
      }
    }
    throw new NotFoundException(`Eval suite "${slug}" not found`);
  }

  async saveSuite(input: {
    scope: 'project' | 'user';
    projectId?: string | null;
    explicitAgentsRoot?: string;
    suite: EvalSuiteDefinition;
    cases?: EvalCaseDefinition[];
  }): Promise<LoadedEvalSuite> {
    const validatedSuite = EvalSuiteSchema.parse(input.suite);
    const root = await this.resolveSuitesRoot(input.scope, input.projectId, input.explicitAgentsRoot);
    const suiteDir = join(root, validatedSuite.id);
    const casesDir = join(suiteDir, 'cases');
    await mkdir(casesDir, { recursive: true });
    await writeFile(join(suiteDir, 'suite.yaml'), PortableEvalSuiteCodec.serializeSuite(validatedSuite), 'utf8');

    if (input.cases) {
      for (const evalCase of input.cases) {
        const validatedCase = EvalCaseSchema.parse(evalCase);
        await writeFile(join(casesDir, `${validatedCase.id}.md`), PortableEvalSuiteCodec.serializeCase(validatedCase), 'utf8');
      }
    }

    const loaded = await this.readSuiteFromDir(input.scope, validatedSuite.id, suiteDir);
    if (!loaded) throw new Error(`Failed to reload saved eval suite "${validatedSuite.id}"`);
    return loaded;
  }

  async saveCase(input: {
    scope: 'project' | 'user';
    projectId?: string | null;
    explicitAgentsRoot?: string;
    suiteSlug: string;
    evalCase: EvalCaseDefinition;
  }): Promise<LoadedEvalSuite> {
    const slug = toDotAgentsSlug(input.suiteSlug, 80, '');
    const validatedCase = EvalCaseSchema.parse(input.evalCase);
    const root = await this.resolveSuitesRoot(input.scope, input.projectId, input.explicitAgentsRoot);
    const suiteDir = join(root, slug);
    const casesDir = join(suiteDir, 'cases');
    await mkdir(casesDir, { recursive: true });
    await writeFile(join(casesDir, `${validatedCase.id}.md`), PortableEvalSuiteCodec.serializeCase(validatedCase), 'utf8');
    const loaded = await this.readSuiteFromDir(input.scope, slug, suiteDir);
    if (!loaded) throw new NotFoundException(`Eval suite "${slug}" not found`);
    return loaded;
  }

  async deleteSuite(input: { scope: 'project' | 'user'; projectId?: string | null; explicitAgentsRoot?: string; slug: string }): Promise<{ deleted: boolean }> {
    const slug = toDotAgentsSlug(input.slug, 80, '');
    if (!slug) throw new BadRequestException('Invalid eval suite slug');
    const root = await this.resolveSuitesRoot(input.scope, input.projectId, input.explicitAgentsRoot);
    await rm(join(root, slug), { recursive: true, force: true });
    return { deleted: true };
  }

  private async readSuiteFromDir(scope: 'project' | 'user', slug: string, suiteDir: string): Promise<LoadedEvalSuite | null> {
    const suiteYaml = await readFile(join(suiteDir, 'suite.yaml'), 'utf8').catch(() => null);
    if (!suiteYaml) return null;
    const suite = PortableEvalSuiteCodec.parseSuite(suiteYaml, slug);

    const casesDir = join(suiteDir, 'cases');
    const caseEntries = await readdir(casesDir, { withFileTypes: true }).catch(() => []);
    const cases: EvalCaseDefinition[] = [];
    for (const entry of caseEntries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      const caseSlug = entry.name.slice(0, -'.md'.length);
      const raw = await readFile(join(casesDir, entry.name), 'utf8').catch(() => null);
      if (!raw) continue;
      cases.push(PortableEvalSuiteCodec.parseCase(raw, caseSlug));
    }

    const fixturesDir = join(suiteDir, 'fixtures');
    const fixtureFiles = await listFilesRecursive(fixturesDir).catch(() => []);

    return {
      scope,
      slug,
      suiteDir,
      fixturesDir,
      suite,
      cases,
      fixtureFiles,
    };
  }
}
