import { createHash, randomUUID } from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';
import type { HarnessReconciliationResult, HarnessResourceType } from '@/server/shared/schemas/harness-git.schema';
import { HarnessProjectionStateEntity } from '../entities/harness-projection-state.entity';
import { HarnessTrustDecisionEntity } from '../entities/harness-trust-decision.entity';
import { HarnessFilesystemStore } from './harness-filesystem.store';
import { HarnessTrustPolicy } from './harness-trust-policy.service';

const DIRECTORY_TO_TYPE: Record<string, HarnessResourceType> = { agents: 'agent', agencies: 'agency', skills: 'skill', commands: 'command', mcps: 'mcp', triggers: 'trigger', memories: 'memory', recordings: 'recording', 'browser-sessions': 'browser-session' };
type Document = { path: string; type: HarnessResourceType; value: Record<string, unknown>; digest: string; approved: boolean };

@Injectable()
export class HarnessReconciliationService {
  constructor(
    private readonly filesystem: HarnessFilesystemStore,
    private readonly trust: HarnessTrustPolicy,
    private readonly snapshots: BuildProjectSnapshotUseCase,
    private readonly applySnapshot: ApplyProjectSnapshotUseCase,
    private readonly dataSource: DataSource,
    @InjectRepository(HarnessTrustDecisionEntity) private readonly decisions: Repository<HarnessTrustDecisionEntity>,
    @InjectRepository(HarnessProjectionStateEntity) private readonly states: Repository<HarnessProjectionStateEntity>,
  ) {}

  async inspect(projectRoot: string, projectId?: string): Promise<HarnessReconciliationResult> { return (await this.analyze(projectRoot, projectId)).result; }

  async decide(projectId: string, projectRoot: string, input: { path: string; digest: string; decision: 'trusted' | 'rejected'; reason?: string; userId?: string }): Promise<void> {
    const document = (await this.analyze(projectRoot, projectId)).documents.find((item) => item.path === input.path && item.digest === input.digest);
    if (!document) throw new ConflictException('The reviewed resource changed; refresh the diff before deciding');
    await this.decisions.upsert({ id: randomUUID(), projectId, resourcePath: input.path, resourceType: document.type, digest: input.digest, decision: input.decision, reason: input.reason ?? null, userId: input.userId ?? null }, ['projectId', 'resourcePath', 'digest']);
  }

  async apply(projectId: string, projectRoot: string): Promise<HarnessReconciliationResult> {
    const analysis = await this.analyze(projectRoot, projectId);
    if (analysis.result.conflicts.length || analysis.result.rejected.length) return analysis.result;
    const approved = analysis.documents.filter((item) => item.approved);
    if (!approved.length) return analysis.result;
    const snapshot = await this.snapshots.execute(projectId);
    this.projectDocuments(snapshot, approved);
    try {
      await this.applySnapshot.execute(projectId, snapshot);
      await this.persistStates(projectId, approved, 'applied', null);
    } catch (error) {
      await this.persistStates(projectId, approved, 'error', error instanceof Error ? error.message : String(error));
      throw error;
    }
    return this.inspect(projectRoot, projectId);
  }

  private async persistStates(projectId: string, documents: Document[], status: 'applied' | 'error', error: string | null): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      for (const item of documents) await manager.getRepository(HarnessProjectionStateEntity).upsert({ id: randomUUID(), projectId, resourcePath: item.path, resourceType: item.type, appliedDigest: status === 'applied' ? item.digest : null, status, lastError: error }, ['projectId', 'resourcePath']);
    });
  }

  private async analyze(projectRoot: string, projectId?: string): Promise<{ result: HarnessReconciliationResult; documents: Document[] }> {
    const manifest = await this.filesystem.readManifest(projectRoot);
    const files = await this.filesystem.listResourceFiles(projectRoot);
    const declared = new Set(Object.values(manifest.resources).flat().map((entry) => entry.path));
    const states = projectId ? await this.states.findBy({ projectId }) : [];
    const stateByPath = new Map(states.map((state) => [state.resourcePath, state]));
    const decisions = projectId ? await this.decisions.findBy({ projectId }) : [];
    const decisionByKey = new Map(decisions.map((item) => [`${item.resourcePath}:${item.digest}`, item.decision]));
    const result: HarnessReconciliationResult = { created: [], updated: [], archived: [], conflicts: [], pendingReview: [], rejected: [] };
    const documents: Document[] = [];
    const lowerPaths = new Set<string>();
    for (const path of files) {
      if (lowerPaths.has(path.toLowerCase())) { result.rejected.push({ path, reason: 'case-insensitive path collision' }); continue; }
      lowerPaths.add(path.toLowerCase());
      try {
        const type = DIRECTORY_TO_TYPE[path.split('/')[1] ?? ''];
        if (!type) { result.rejected.push({ path, reason: 'unknown resource directory' }); continue; }
        const value = await this.filesystem.readResource(projectRoot, path) as Record<string, unknown>;
        const digest = createHash('sha256').update(this.canonical(value)).digest('hex');
        const policy = this.trust.evaluate(type, value);
        const decision = decisionByKey.get(`${path}:${digest}`);
        if (!declared.has(path)) result.conflicts.push({ path, message: 'resource file is not declared in manifest.yaml' });
        else if (decision === 'rejected') result.rejected.push({ path, reason: 'rejected by local trust decision' });
        else if (policy.decision === 'review-required' && decision !== 'trusted') result.pendingReview.push({ path, reason: `${policy.reason ?? 'review required'} [sha256:${digest}]` });
        else (stateByPath.get(path)?.appliedDigest ? result.updated : result.created).push(path);
        documents.push({ path, type, value, digest, approved: declared.has(path) && decision !== 'rejected' && (policy.decision === 'trusted' || decision === 'trusted') });
      } catch (error) { result.rejected.push({ path, reason: error instanceof Error ? error.message : String(error) }); }
    }
    const existing = new Set(files);
    for (const path of declared) if (!existing.has(path)) result.conflicts.push({ path, message: 'declared resource file is missing' });
    for (const state of states) if (!declared.has(state.resourcePath)) result.archived.push(state.resourcePath);
    return { result, documents };
  }

  private projectDocuments(snapshot: ProjectSnapshot, documents: Document[]): void {
    const grouped = new Map<HarnessResourceType, Record<string, unknown>[]>();
    for (const item of documents) grouped.set(item.type, [...(grouped.get(item.type) ?? []), item.value]);
    if (grouped.has('agent')) snapshot.harness.agents = grouped.get('agent') as ProjectSnapshot['harness']['agents'];
    if (grouped.has('agency')) snapshot.harness.agencies = grouped.get('agency') as ProjectSnapshot['harness']['agencies'];
    if (grouped.has('skill')) snapshot.harness.skills = grouped.get('skill') as ProjectSnapshot['harness']['skills'];
    if (grouped.has('command')) snapshot.harness.commands = grouped.get('command') as ProjectSnapshot['harness']['commands'];
    if (grouped.has('mcp')) snapshot.harness.mcps = grouped.get('mcp') as ProjectSnapshot['harness']['mcps'];
    if (grouped.has('trigger')) snapshot.triggers = grouped.get('trigger') as ProjectSnapshot['triggers'];
    if (grouped.has('memory')) snapshot.memories.entries = grouped.get('memory') as ProjectSnapshot['memories']['entries'];
    if (grouped.has('recording')) snapshot.recordings = grouped.get('recording') as ProjectSnapshot['recordings'];
    if (grouped.has('browser-session')) snapshot.browserSessions = grouped.get('browser-session') as ProjectSnapshot['browserSessions'];
  }

  private canonical(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map((item) => this.canonical(item)).join(',')}]`;
    if (value && typeof value === 'object') return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${this.canonical(item)}`).join(',')}}`;
    return JSON.stringify(value);
  }
}
