import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { EVAL_PROPOSAL_CREATOR, type EvalProposalCreator } from '@/server/lilka/evals/domain/contracts/eval-proposal-creator.port';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { skillPackageVersion } from '@/server/lilka/skills/domain/services/skill-learning-package';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { AgencyGraphTopologyService } from '@/server/lilka/steps/domain/services/agency-graph-topology.service';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { EvalProposalEntity } from '../entities/eval-proposal.entity';
import { agencyEvalVersion, evalTargetVersion } from './eval-target-version';
import { MemoryEngineProposalAuthorityService } from './memory-engine-proposal-authority.service';
import { MemoryProposalTargetService } from './memory-proposal-target.service';

/** A compensating proposal restores one reviewed effect, never a whole group.
 * Snapshots and the permitted inverse are owned by the server, not model flags. */
@Injectable()
export class EvalCompensationService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly access: MemoryEngineAccessService,
    private readonly modules: ModuleRef,
  ) {}
  private async initialize() {
    await this.db.query('CREATE TABLE IF NOT EXISTS eval_effect_snapshots (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
    await this.db.query('CREATE TABLE IF NOT EXISTS eval_compensation_effects (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
  }
  private digest(value: unknown) {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
  }
  private owner(proposal: EvalProposalEntity) {
    return proposal.projectId
      ? { type: MemoryStoreScopeType.PROJECT, id: proposal.projectId }
      : (proposal.metadata?.memoryOwner as { type: MemoryStoreScopeType; id: string });
  }
  private async authorize(proposal: EvalProposalEntity) {
    const owner = this.owner(proposal);
    if (!owner?.id) throw new BadRequestException('Compensation requires an owned target');
    return this.access.resolve({ scopeType: owner.type, ...(owner.type === 'project' ? { projectId: owner.id } : { expectedPrincipal: owner.id }) }, true);
  }
  private async snapshot(proposal: EvalProposalEntity, targetId = proposal.targetId): Promise<Record<string, unknown> | null> {
    if (proposal.targetType === EvalTargetType.AGENT_PROMPT) {
      const agent = await this.db.getRepository(AgentEntity).findOneBy({ id: targetId as never, scopeProjectId: proposal.projectId as never });
      if (!agent) throw new BadRequestException('Compensation agent unavailable');
      const permissions = await this.db.getRepository(ToolCallPermissionEntity).findBy({ agentId: agent.id });
      return {
        id: agent.id,
        systemPrompt: agent.systemPrompt,
        permissions: permissions.sort((a, b) => a.id.localeCompare(b.id)),
        version: evalTargetVersion(agent.systemPrompt ?? ''),
      };
    }
    if (proposal.targetType === EvalTargetType.AGENCY) {
      const agency = await this.db
        .getRepository(AgencyEntity)
        .findOne({ where: { id: targetId as never, projectId: proposal.projectId as never }, relations: { steps: true } });
      if (!agency) throw new BadRequestException('Compensation agency unavailable');
      return {
        id: agency.id,
        name: agency.name,
        description: agency.description,
        entryStepId: agency.entryStepId,
        steps: agency.steps
          .map((step) => ({
            id: step.id,
            name: step.name,
            description: step.description,
            agentId: step.agentId,
            stepKind: step.stepKind,
            allowedNextStepIds: step.allowedNextStepIds,
            parentId: step.parentId,
            subAgencyId: step.subAgencyId,
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
        version: agencyEvalVersion(agency),
      };
    }
    if (proposal.targetType === EvalTargetType.MEMORY) {
      const change = proposal.proposedChange ?? {};
      if (typeof change.path !== 'string') throw new BadRequestException('Compensation memory path unavailable');
      return this.modules.get(MemoryProposalTargetService, { strict: false }).compensationSnapshot(this.owner(proposal), change.path);
    }
    if (proposal.targetType === EvalTargetType.SKILL) {
      if (!proposal.projectId) throw new BadRequestException('Compensation skill requires project');
      if (!targetId) return null;
      return this.modules.get(SkillMutationService, { strict: false }).snapshotForCompensation(targetId, proposal.projectId);
    }
    if (proposal.targetType === EvalTargetType.HOOK) {
      const { DotAgentsHookLoaderService } = await import('@/server/lilka/hooks/application/services/dotagents-hook-loader.service.js');
      const hookLoader = this.modules.get(DotAgentsHookLoaderService, { strict: false });
      const change = proposal.proposedChange ?? {};
      const list = await hookLoader.list(proposal.projectId);
      const slug = String(change.slug ?? targetId ?? '')
        .split('/')
        .pop()
        ?.replace(/\.ts$/i, '');
      const existing = list.hooks.find((h) => h.slug === slug);
      return existing
        ? {
            path: existing.relativePath,
            event: existing.event,
            packSlug: existing.packSlug ?? null,
            slug: existing.slug,
            source: existing.source,
            version: evalTargetVersion(existing.source),
          }
        : null;
    }
    if (proposal.targetType === EvalTargetType.TOOL) {
      const { DotAgentsToolFilesService } = await import('@/server/lilka/tools/application/services/dotagents-tool-files.service.js');
      const toolFiles = this.modules.get(DotAgentsToolFilesService, { strict: false });
      const change = proposal.proposedChange ?? {};
      const catalog = proposal.projectId ? await toolFiles.listProjectTools(proposal.projectId) : await toolFiles.listGlobalCatalog();
      const slug = String(change.slug ?? targetId ?? '')
        .split('/')
        .pop()
        ?.replace(/\.ts$/i, '');
      const existing = catalog.tools.find((t) => t.slug === slug && (!change.packSlug || t.packSlug === change.packSlug));
      return existing
        ? {
            path: existing.relativePath,
            packSlug: existing.packSlug,
            slug: existing.slug,
            source: existing.source,
            version: evalTargetVersion(existing.source),
          }
        : null;
    }
    throw new BadRequestException('Use the evaluated engine rollback workflow for this target');
  }
  async capture(proposal: EvalProposalEntity) {
    if (proposal.source !== 'eval-engine' || proposal.targetType === EvalTargetType.MEMORY_ENGINE) return;
    await this.initialize();
    await this.authorize(proposal);
    const [existing] = await this.db.query('SELECT payload FROM eval_effect_snapshots WHERE id=?', [proposal.id]);
    const before = await this.snapshot(proposal);
    if (existing) {
      const previous = JSON.parse(existing.payload);
      const observed = previous.state === 'completed' ? await this.snapshot(proposal, previous.targetId) : before;
      if (this.digest(previous.state === 'completed' ? previous.after : previous.before) !== this.digest(observed)) {
        let confirmed = false;
        const tableName =
          proposal.targetType === EvalTargetType.AGENT_PROMPT
            ? 'eval_prompt_effects'
            : proposal.targetType === EvalTargetType.AGENCY
              ? 'eval_agency_graph_effects'
              : null;
        if (previous.state === 'captured' && tableName) {
          const [table] = await this.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [tableName]);
          const [journal] = table ? await this.db.query(`SELECT payload FROM ${tableName} WHERE id=?`, [proposal.id]) : [];
          const receipt = journal ? JSON.parse(journal.payload) : null;
          confirmed =
            !!receipt &&
            receipt.afterVersion === observed?.version &&
            (proposal.targetType !== EvalTargetType.AGENT_PROMPT ||
              receipt.afterPermissionsDigest === evalTargetVersion(JSON.stringify(observed?.permissions)));
        }
        if (previous.state === 'captured' && proposal.targetType === EvalTargetType.MEMORY) {
          const [receipt] = await this.db.query('SELECT payload FROM native_memory_requests WHERE scope=? AND request_key=?', [
            `${previous.owner.type}:${previous.owner.id}`,
            `eval-proposal:${proposal.id}`,
          ]);
          const written = receipt ? JSON.parse(receipt.payload) : null;
          confirmed =
            !!written &&
            this.digest({
              path: written.path,
              body: written.body,
              version: evalTargetVersion(written.body),
              title: written.title,
              metadata: written.metadata ?? null,
              sourceIds: written.sourceIds,
              taskId: written.taskId,
            }) === this.digest(observed);
        }
        if (previous.state === 'captured' && proposal.targetType === EvalTargetType.SKILL && proposal.targetId) {
          const [table] = await this.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='skill_package_requests'");
          const [receipt] = table ? await this.db.query('SELECT payload FROM skill_package_requests WHERE operation_key=?', [`learning:${proposal.id}`]) : [];
          confirmed = !!receipt && this.digest(JSON.parse(receipt.payload).snapshot) === this.digest(observed);
        }
        if (!confirmed) throw new ConflictException('Captured effect base changed; reconcile before retry');
        return { reconciled: true, targetId: previous.targetId };
      }
      if (previous.state === 'completed') return { reconciled: true, targetId: previous.targetId };
      return;
    }
    const expected = proposal.targetType === EvalTargetType.SKILL ? proposal.proposedChange?.baseSkillVersion : proposal.proposedChange?.expectedVersion;
    const observedVersion =
      before && proposal.targetType === EvalTargetType.SKILL
        ? skillPackageVersion(before as unknown as { name: string; description: string }, before.files as { path: string; content: string }[])
        : before?.version;
    if (before && (typeof expected !== 'string' || expected !== observedVersion))
      throw new ConflictException('Target changed since review; effect base differs from reviewed proposal');
    await this.db.query('INSERT OR IGNORE INTO eval_effect_snapshots VALUES (?,?)', [
      proposal.id,
      JSON.stringify({
        principalId: (await this.authorize(proposal)).principalId,
        owner: this.owner(proposal),
        targetType: proposal.targetType,
        targetId: proposal.targetId,
        before,
        originalChange: proposal.proposedChange,
        sourceHashes: proposal.metadata?.learningSourceHashes ?? {},
        state: 'captured',
      }),
    ]);
  }
  async complete(proposal: EvalProposalEntity, targetId: string | null) {
    await this.initialize();
    const [row] = await this.db.query('SELECT payload FROM eval_effect_snapshots WHERE id=?', [proposal.id]);
    if (!row) return;
    const effect = JSON.parse(row.payload);
    const after = await this.snapshot(proposal, targetId);
    if (effect.state === 'completed' && this.digest(effect.after) !== this.digest(after)) throw new ConflictException('Effect changed after checkpoint');
    await this.db.query('UPDATE eval_effect_snapshots SET payload=? WHERE id=?', [
      JSON.stringify({ ...effect, targetId, after, state: 'completed', completedAt: new Date().toISOString() }),
      proposal.id,
    ]);
  }
  async derive(input: { id: string; expectedPrincipal?: string }) {
    await this.initialize();
    const original = await this.db.getRepository(EvalProposalEntity).findOneByOrFail({ id: input.id });
    if (original.status !== 'applied') throw new ConflictException('Only an applied effect can be compensated');
    const authorized = await this.authorize(original);
    if (input.expectedPrincipal && input.expectedPrincipal !== authorized.principalId) throw new ConflictException('Active account changed');
    const [row] = await this.db.query('SELECT payload FROM eval_effect_snapshots WHERE id=?', [original.id]);
    if (!row || JSON.parse(row.payload).state !== 'completed')
      throw new ConflictException('Reviewed before/after snapshot unavailable; no safe inverse inferred');
    const effect = JSON.parse(row.payload);
    if (effect.principalId !== authorized.principalId) throw new ConflictException('Original effect belongs to another principal');
    if (this.digest(await this.snapshot(original, effect.targetId)) !== this.digest(effect.after))
      throw new ConflictException('Target changed after applied effect');
    return this.modules.get<EvalProposalCreator>(EVAL_PROPOSAL_CREATOR, { strict: false }).execute({
      source: 'compensation',
      projectId: original.projectId,
      targetType: original.targetType,
      targetId: effect.targetId,
      title: `Restore reviewed state: ${original.title}`.slice(0, 200),
      rationale: 'Compensate one applied effect after checking its exact current state. Related group effects remain unchanged.',
      proposedChange: {
        action: 'compensate',
        effectId: original.id,
        expectedVersion: this.digest(effect.after),
        reviewedDiff: { before: effect.after, after: effect.before },
      },
      validationPlan: 'Server-owned before/after snapshot, source ownership, current target digest CAS and readback.',
      idempotencyKey: `compensate:${original.id}:${this.digest(effect.after)}`,
      metadata: { compensationEffectId: original.id, requiresReview: true, ...(original.projectId ? {} : { memoryOwner: effect.owner }) },
    });
  }
  async apply(proposal: EvalProposalEntity) {
    await this.initialize();
    await this.authorize(proposal);
    await this.modules.get(MemoryEngineProposalAuthorityService, { strict: false }).assertAllowed(proposal, true);
    const id = String(proposal.metadata?.compensationEffectId);
    const [row] = await this.db.query('SELECT payload FROM eval_effect_snapshots WHERE id=?', [id]);
    if (!row) throw new ConflictException('Compensation checkpoint unavailable');
    const effect = JSON.parse(row.payload);
    const original = await this.db.getRepository(EvalProposalEntity).findOneByOrFail({ id });
    const current = await this.snapshot(original, effect.targetId);
    const [applied] = await this.db.query('SELECT payload FROM eval_compensation_effects WHERE id=?', [proposal.id]);
    if (applied && (JSON.parse(applied.payload).state === 'completed' || this.digest(current) === this.digest(effect.before))) {
      if (JSON.parse(applied.payload).state === 'completed' && JSON.parse(applied.payload).digest !== this.digest(current))
        throw new ConflictException('Compensated state changed after checkpoint');
      await this.db.query('INSERT OR REPLACE INTO eval_compensation_effects VALUES (?,?)', [
        proposal.id,
        JSON.stringify({ state: 'completed', digest: this.digest(current), originalProposalId: id, completedAt: new Date().toISOString() }),
      ]);
      return {
        targetType: proposal.targetType,
        targetId: effect.targetId,
        summary: 'Reconciled compensated effect',
        details: { originalProposalId: id, reconciled: true },
      };
    }
    if (this.digest(current) !== this.digest(effect.after)) throw new ConflictException('Target changed after reviewed effect');
    await this.db.query('INSERT OR REPLACE INTO eval_compensation_effects VALUES (?,?)', [
      proposal.id,
      JSON.stringify({ state: 'applying', originalProposalId: id, startedAt: new Date().toISOString() }),
    ]);
    if (proposal.targetType === EvalTargetType.MEMORY) {
      await this.modules.get(MemoryProposalTargetService, { strict: false }).restoreCompensation(effect.owner, effect.before, effect.after.version);
    } else if (proposal.targetType === EvalTargetType.SKILL) {
      await this.modules.get(SkillMutationService, { strict: false }).compensateReviewedPackage({ before: effect.before, after: effect.after });
    } else if (proposal.targetType === EvalTargetType.HOOK && effect.before?.source) {
      const { DotAgentsHookLoaderService } = await import('@/server/lilka/hooks/application/services/dotagents-hook-loader.service.js');
      const hookLoader = this.modules.get(DotAgentsHookLoaderService, { strict: false });
      const scope = proposal.projectId ? 'project' : 'user';
      if (effect.before.packSlug) {
        await hookLoader.savePackHookSource({
          scope,
          projectId: proposal.projectId,
          packSlug: effect.before.packSlug,
          slug: effect.before.slug,
          source: effect.before.source,
        });
      } else {
        await hookLoader.saveHookSource({
          scope,
          projectId: proposal.projectId,
          event: effect.before.event,
          slug: effect.before.slug,
          source: effect.before.source,
        });
      }
    } else if (proposal.targetType === EvalTargetType.TOOL && effect.before?.source) {
      const { DotAgentsToolFilesService } = await import('@/server/lilka/tools/application/services/dotagents-tool-files.service.js');
      const { DotAgentsToolLoaderService } = await import('@/server/lilka/tools/application/services/dotagents-tool-loader.service.js');
      const toolFiles = this.modules.get(DotAgentsToolFilesService, { strict: false });
      await toolFiles.saveToolSource({
        scope: proposal.projectId ? 'project' : 'user',
        projectId: proposal.projectId,
        packSlug: effect.before.packSlug,
        slug: effect.before.slug,
        source: effect.before.source,
      });
      this.modules.get(DotAgentsToolLoaderService, { strict: false })?.invalidateProjectToolsCache(proposal.projectId ?? undefined);
    } else
      await runSerializedTransaction(this.db, async (manager) => {
        await this.authorize(proposal);
        if (this.digest(await this.snapshot(original, effect.targetId)) !== this.digest(effect.after))
          throw new ConflictException('Target changed before compensation commit');
        if (proposal.targetType === EvalTargetType.AGENT_PROMPT) {
          await manager.getRepository(AgentEntity).update(effect.targetId, { systemPrompt: effect.before.systemPrompt });
          const ids = new Set(effect.before.permissions.map((permission: { id: string }) => permission.id));
          for (const permission of effect.after.permissions)
            if (!ids.has(permission.id)) await manager.getRepository(ToolCallPermissionEntity).delete(permission.id);
          for (const permission of effect.before.permissions) {
            if (
              permission.skillId &&
              !(await manager.getRepository(SkillEntity).findOneBy({ id: permission.skillId, originProjectId: proposal.projectId as string }))
            )
              throw new ConflictException('Restored permission skill changed ownership');
            await manager.getRepository(ToolCallPermissionEntity).save(permission);
          }
        } else if (proposal.targetType === EvalTargetType.AGENCY) {
          const before = effect.before;
          // nestjs-doctor-ignore-next-line architecture/no-manual-instantiation
          new AgencyGraphTopologyService().validate(before);
          for (const step of before.steps) {
            if (step.agentId && !(await manager.getRepository(AgentEntity).findOneBy({ id: step.agentId, scopeProjectId: proposal.projectId as never })))
              throw new ConflictException('Restored graph agent changed ownership');
            if (step.parentId || step.subAgencyId) throw new ConflictException('Nested graph compensation requires explicit review');
          }
          await manager
            .getRepository(AgencyEntity)
            .update(effect.targetId, { name: before.name, description: before.description, entryStepId: before.entryStepId });
          for (const step of before.steps) await manager.getRepository(StepEntity).save({ ...step, agencyId: effect.targetId });
          const oldIds = new Set(before.steps.map((step: { id: string }) => step.id));
          for (const step of effect.after.steps) if (!oldIds.has(step.id)) await manager.getRepository(StepEntity).delete(step.id);
        } else throw new BadRequestException('Compensation target unsupported');
      });
    const observed = await this.snapshot(original, effect.targetId);
    if (
      proposal.targetType !== EvalTargetType.SKILL &&
      JSON.stringify({ ...observed, version: undefined }) !== JSON.stringify({ ...effect.before, version: undefined })
    )
      throw new ConflictException('Compensation readback differs');
    await this.db.query('INSERT OR REPLACE INTO eval_compensation_effects VALUES (?,?)', [
      proposal.id,
      JSON.stringify({ state: 'completed', digest: this.digest(observed), originalProposalId: id, completedAt: new Date().toISOString() }),
    ]);
    return {
      targetType: proposal.targetType,
      targetId: effect.targetId,
      summary: 'Restored reviewed state of one applied effect',
      details: { originalProposalId: id, compensated: true },
    };
  }
}
