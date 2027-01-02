import { BadRequestException, Injectable } from '@nestjs/common';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { HarnessRefResolverService } from '@/server/lilka/projects/domain/services/harness-ref-resolver.service';
import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { buildHarnessRef } from '@/server/shared/helpers/harness-ref.helper';
import type { UUID } from '@/server/shared/types/uuid';

export interface CloudManifest {
  schemaVersion: 2;
  runtime: { name: 'lilka'; version: string; entrypoint: string };
  target: { kind: 'agent' | 'agency'; id: string };
  tools?: string[];
  secrets?: string[];
  network?: { allowHosts: string[] };
  filesystem?: { writable: boolean; maxBytes: number };
  limits?: { durationMs: number; memoryMiB: number; cpuMillis: number };
}

export interface SnapshotAgentSource {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  modelRequirements?: string[];
  skills?: Array<{ id: string; name: string; description: string; content: string }>;
  tools?: Array<{ id: string; name: string; description: string; parametersSchema: Record<string, unknown> }>;
}

export interface SnapshotAgencySource {
  id: string;
  name: string;
  description: string;
  entryStepId: string;
  steps: Array<{
    id: string;
    name: string;
    prompt: string;
    agent: SnapshotAgentSource;
    allowedNextStepIds: string[];
    stepKind?: 'normal' | 'quality_gate' | 'final' | 'fail';
    qualityGate?: { includes: string };
    maxAttempts?: number;
    numberOfReexecutions?: number;
  }>;
}

const CLOUD_RUNTIME_ENTRYPOINT = 'runtime/main.ts';
const CLOUD_RUNTIME_VERSION = process.env.npm_package_version ?? '0.0.1';

@Injectable()
export class CloudAgencyArtifactSourceBuilder {
  constructor(private readonly harnessRefs: HarnessRefResolverService) {}

  async build(input: {
    agency: AgencyEntity;
    steps: StepEntity[];
    agents: AgentEntity[];
    sourceVersion: string;
    secrets?: string[];
    allowHosts?: string[];
  }): Promise<{ manifest: CloudManifest; source: { kind: 'agency'; value: SnapshotAgencySource }; sourceVersion: string }> {
    const projectId = input.agency.projectId;
    if (!projectId) throw new BadRequestException('Agency must belong to a project before publishing to Lilka Cloud');
    if (!input.agency.entryStepId) throw new BadRequestException('Agency entry step is required for cloud publishing');
    const executableSteps = input.steps.filter((step) => step.stepKind !== 'final' && step.stepKind !== 'fail');
    if (!executableSteps.length) throw new BadRequestException('Agency requires at least one executable step');
    const entryStep = input.steps.find((step) => step.id === input.agency.entryStepId);
    if (!entryStep || entryStep.stepKind === 'final' || entryStep.stepKind === 'fail') {
      throw new BadRequestException('Agency entry step must be an executable step');
    }
    if (input.steps.some((step) => step.subAgencyId)) {
      throw new BadRequestException('Sub-agency steps are not supported in cloud publishing yet');
    }
    if (input.steps.some((step) => step.parentId)) {
      throw new BadRequestException('Parallel steps are not supported in cloud publishing yet');
    }
    if (input.steps.some((step) => step.stepKind === 'human_gate')) {
      throw new BadRequestException('Human gate stations are not supported in cloud publishing yet');
    }

    const agencyRef = await this.harnessRefs.getOrCreateHarnessRef(projectId, 'agency', input.agency.id);
    const agentById = new Map(input.agents.map((agent) => [agent.id, agent]));
    const snapshotAgents = new Map<string, SnapshotAgentSource>();
    const toolIds = new Set<string>();

    for (const step of executableSteps) {
      if (!step.agentId) throw new BadRequestException(`Step "${step.name}" is missing an agent`);
      const agent = agentById.get(step.agentId);
      if (!agent) throw new BadRequestException(`Agent for step "${step.name}" was not found`);
      const snapshotAgent = this.toSnapshotAgent(projectId, agent, toolIds);
      snapshotAgents.set(agent.id, snapshotAgent);
    }

    const manifest: CloudManifest = {
      schemaVersion: 2,
      runtime: { name: 'lilka', version: CLOUD_RUNTIME_VERSION, entrypoint: CLOUD_RUNTIME_ENTRYPOINT },
      target: { kind: 'agency', id: agencyRef },
      tools: [...toolIds].sort(),
      secrets: [...(input.secrets ?? ['MODEL_API_KEY'])].sort(),
      network: { allowHosts: [...(input.allowHosts ?? [])].sort() },
      filesystem: { writable: false, maxBytes: 0 },
      limits: { durationMs: 300_000, memoryMiB: 512, cpuMillis: 1_000 },
    };

    const source: SnapshotAgencySource = {
      id: agencyRef,
      name: input.agency.name,
      description: input.agency.description,
      entryStepId: buildHarnessRef('step', input.agency.entryStepId),
      steps: input.steps.map((step) => {
        if (step.stepKind === 'final' || step.stepKind === 'fail') {
          const stepRef = buildHarnessRef('step', step.id);
          return {
            id: stepRef,
            name: step.name,
            prompt: step.description?.trim() || step.name,
            agent: {
              id: stepRef,
              name: step.name,
              description: step.description ?? '',
              systemPrompt: step.description?.trim() || step.name,
              modelRequirements: ['openai-compatible'],
              skills: [],
              tools: [],
            },
            allowedNextStepIds: [],
            stepKind: step.stepKind,
            maxAttempts: 1,
          };
        }
        if (step.stepKind === 'human_gate') {
          throw new BadRequestException(`Human gate station "${step.name}" is not supported in cloud execution yet.`);
        }
        const agent = agentById.get(step.agentId as UUID)!;
        const snapshotAgent = snapshotAgents.get(agent.id)!;
        const stepRef = buildHarnessRef('step', step.id);
        return {
          id: stepRef,
          name: step.name,
          prompt: step.description?.trim() || agent.systemPrompt?.trim() || step.name,
          agent: snapshotAgent,
          allowedNextStepIds: (step.allowedNextStepIds ?? []).map((id) => buildHarnessRef('step', id)),
          stepKind: step.stepKind,
          maxAttempts: Math.max(1, (step.maxRetries ?? 0) + 1),
          numberOfReexecutions: step.numberOfReexecutions ?? 1,
        };
      }),
    };

    if (!source.steps.some((step) => step.id === buildHarnessRef('step', input.agency.entryStepId!))) {
      throw new BadRequestException('Agency entry step must be an executable step');
    }

    return { manifest, source: { kind: 'agency', value: source }, sourceVersion: input.sourceVersion };
  }

  private toSnapshotAgent(projectId: UUID, agent: AgentEntity, toolIds: Set<string>): SnapshotAgentSource {
    const agentRef = buildHarnessRef('agent', agent.id);
    const skills =
      agent.toolCallPermissions
        ?.filter((permission) => permission.kind === ToolCallPermissionKind.SKILL && permission.skill)
        .map((permission) => {
          const skill = permission.skill!;
          const root = skill.files?.find((file) => file.path === 'SKILL.md') ?? skill.files?.[0];
          return {
            id: buildHarnessRef('skill', skill.id),
            name: skill.name,
            description: skill.description ?? '',
            content: root?.content ?? '',
          };
        }) ?? [];
    const tools =
      agent.toolCallPermissions
        ?.filter((permission) => permission.kind === ToolCallPermissionKind.TOOL && permission.tool)
        .map((permission) => {
          const tool = permission.tool!;
          const toolRef = tool.ref ?? buildHarnessRef('tool', tool.id);
          toolIds.add(toolRef);
          return {
            id: toolRef,
            name: tool.displayName ?? tool.name,
            description: tool.description ?? '',
            parametersSchema: (tool.parametersSchema as Record<string, unknown>) ?? { type: 'object' },
          };
        }) ?? [];

    return {
      id: agentRef,
      name: agent.name,
      description: agent.description,
      systemPrompt: agent.systemPrompt?.trim() || agent.description,
      modelRequirements: this.modelRequirements(agent),
      skills,
      tools,
    };
  }

  private modelRequirements(agent: AgentEntity): string[] {
    const model = agent.resolvedExecutionSequence?.find((entry) => entry.type === 'model');
    const modelName = model?.entity?.name;
    if (typeof modelName === 'string' && modelName.trim()) return [modelName];
    if (agent.model?.name) return [agent.model.name];
    return ['openai-compatible'];
  }
}
