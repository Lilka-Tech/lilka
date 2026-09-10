import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, type Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import type { SystemBehaviorKey } from '@/server/shared/types/system-behavior';

export type BehaviorBinding = {
  agentId: string | null;
  agencyId: string | null;
  triggerId: string | null;
};

/**
 * Rename-proof resolver for behavior-owned resources. Every behavior (context-compression,
 * conversation-title, memory-extraction, self-improvement, chronicle, streaming-status) owns at
 * most one agent, one agency, and one trigger per project, identified by the `behaviorKey` marker
 * column rather than by name. This service is the single source of truth for both resolving those
 * resources and for the hiding filters (agent/agency/trigger with a non-null marker are hidden from
 * Workshop, participant pickers, and the Triggers page).
 */
@Injectable()
export class BehaviorBindingService {
  constructor(
    @Optional() @InjectRepository(AgentEntity) private readonly agents?: Repository<AgentEntity>,
    @Optional() @InjectRepository(AgencyEntity) private readonly agencies?: Repository<AgencyEntity>,
    @Optional() @InjectRepository(TriggerEntity) private readonly triggers?: Repository<TriggerEntity>,
  ) {}

  /** Resolve the owned {agentId, agencyId, triggerId} for a behavior in a project. */
  async resolve(behaviorKey: SystemBehaviorKey, projectId: string): Promise<BehaviorBinding> {
    const [agency, agent, trigger] = await Promise.all([
      this.agencies?.findOne({ where: { behaviorKey, projectId } as never }),
      this.agents?.findOne({ where: { behaviorKey, scopeProjectId: projectId } as never }),
      this.triggers?.findOne({ where: { behaviorKey, projectId } as never }),
    ]);
    return { agentId: agent?.id ?? null, agencyId: agency?.id ?? null, triggerId: trigger?.id ?? null };
  }

  /** The behavior owning a given agency, resolved by marker (null for user-owned agencies). */
  async behaviorForAgency(agencyId: string): Promise<SystemBehaviorKey | null> {
    const agency = await this.agencies?.findOne({ where: { id: agencyId } as never });
    return (agency?.behaviorKey as SystemBehaviorKey | undefined) ?? null;
  }

  /** All triggers owned by a behavior in a project (usually zero or one). */
  async triggersForBehavior(behaviorKey: SystemBehaviorKey, projectId?: string | null): Promise<TriggerEntity[]> {
    if (!this.triggers) return [];
    return this.triggers.find({ where: { behaviorKey, ...(projectId ? { projectId } : {}) } as never });
  }

  /** IDs of all behavior-owned agencies (marker set), for hiding filters. */
  async ownedAgencyIds(projectId?: string | null): Promise<Set<string>> {
    if (!this.agencies) return new Set();
    const rows = await this.agencies.find({
      where: { behaviorKey: Not(IsNull()), ...(projectId ? { projectId } : {}) } as never,
      select: { id: true } as never,
    });
    return new Set(rows.map((row) => row.id));
  }

  /** IDs of all behavior-owned agents (marker set), for hiding filters. */
  async ownedAgentIds(projectId?: string | null): Promise<Set<string>> {
    if (!this.agents) return new Set();
    const rows = await this.agents.find({
      where: { behaviorKey: Not(IsNull()), ...(projectId ? { scopeProjectId: projectId } : {}) } as never,
      select: { id: true } as never,
    });
    return new Set(rows.map((row) => row.id));
  }
}
