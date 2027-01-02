import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import type { EvalProposalCreateData } from '../repositories/eval-proposal.repository';

/** Check again when applying: a target may have moved since proposal creation. */
@Injectable()
export class EvalProjectScopeService {
  constructor(
    private readonly agents: QueryAgentsUseCase,
    private readonly agencies: QueryAgenciesUseCase,
    @Optional() private readonly skills?: QuerySkillByIdUseCase,
  ) {}

  async assertAllowed(proposal: EvalProposalCreateData): Promise<void> {
    if (!proposal.projectId) return;
    const [agents, agencies] = await Promise.all([this.agents.execute(proposal.projectId as UUID), this.agencies.execute(proposal.projectId as UUID)]);
    const agentIds = new Set(agents.map((agent) => agent.id));
    const agencyIds = new Set(agencies.map((agency) => agency.id));
    const stepIds = new Set(agencies.flatMap((agency) => (agency.steps ?? []).map((step) => step.id)));
    const change = proposal.proposedChange ?? {};
    const assertMember = (value: unknown, allowed: Set<string>, label: string) => {
      if (value != null && (typeof value !== 'string' || !allowed.has(value))) {
        throw new BadRequestException(`${label} não pertence ao projeto da proposta.`);
      }
    };
    if (proposal.targetType === EvalTargetType.AGENT_PROMPT) assertMember(proposal.targetId, agentIds, 'Agente');
    if (proposal.targetType === EvalTargetType.AGENCY) assertMember(proposal.targetId, agencyIds, 'Agência');
    if (proposal.targetType === EvalTargetType.SKILL && proposal.targetId) {
      if (!this.skills) throw new BadRequestException('Skill ownership validation unavailable');
      const [skill, error] = await this.skills.execute(proposal.targetId);
      if (error || !skill || skill.originProjectId !== proposal.projectId) throw new BadRequestException('Skill não pertence ao projeto da proposta.');
    }
    if (change.attachSkillId != null) {
      if (!this.skills || typeof change.attachSkillId !== 'string') throw new BadRequestException('Skill attachment ownership validation unavailable');
      const [skill, error] = await this.skills.execute(change.attachSkillId);
      if (error || !skill || skill.originProjectId !== proposal.projectId)
        throw new BadRequestException('Attached skill does not belong to the proposal project');
    }
    assertMember(change.agentId, agentIds, 'Agente');
    assertMember(change.attachToAgentId, agentIds, 'Agente');
    assertMember(change.agencyId, agencyIds, 'Agência');
    if (proposal.targetType === EvalTargetType.AGENCY && change.action === 'update_step' && change.stepId != null) {
      assertMember(change.stepId, stepIds, 'Passo');
    }
    if (proposal.targetType === EvalTargetType.HOOK || proposal.targetType === EvalTargetType.TOOL) {
      this.assertSafeRelativeTarget(change, proposal.targetType);
    }
  }

  private assertSafeRelativeTarget(change: Record<string, unknown>, targetType: EvalTargetType): void {
    const label = targetType === EvalTargetType.HOOK ? 'Hook' : 'Tool';
    for (const key of ['path', 'slug', 'packSlug', 'event'] as const) {
      const value = change[key];
      if (value == null) continue;
      if (typeof value !== 'string' || !value.trim()) {
        throw new BadRequestException(`${label} ${key} inválido.`);
      }
      const normalized = value.trim().replaceAll('\\', '/');
      if (normalized.startsWith('/') || normalized.includes('\0') || normalized.split('/').includes('..')) {
        throw new BadRequestException(`${label} ${key} fora do escopo permitido.`);
      }
    }
  }
}
