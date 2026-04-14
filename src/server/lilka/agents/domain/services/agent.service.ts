import { Inject, Injectable, Logger } from '@nestjs/common';
import { ModelServiceContract } from '@/server/lilka/models/domain/contracts/model-service.contract';
import { SkillServiceContract } from '@/server/lilka/skills/domain/contracts/skill-service.contract';
import { AgentEntity } from '../entities/agent.entity';
import { AgentNotFoundError } from '../errors/agent-not-found.error';
import { AgentsRepository } from '../repositories/agents.repository';

export interface AgentToolPermissionInput {
  toolId: string;
  needsApproval: boolean;
}

export interface AgentCreateData {
  name: string;
  description: string;
  systemPrompt: string;
  modelId?: string;
  toolPermissions?: AgentToolPermissionInput[];
  skillIds?: string[];
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
}

export interface AgentUpdateData {
  id: string;
  name?: string;
  description?: string;
  systemPrompt?: string;
  modelId?: string | null;
  toolPermissions?: AgentToolPermissionInput[];
  skillIds?: string[];
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
}

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);

  constructor(
    private readonly agentsRepository: AgentsRepository,
    @Inject(ModelServiceContract) private readonly modelsContract: ModelServiceContract,
    @Inject(SkillServiceContract) private readonly skillsContract: SkillServiceContract,
  ) {}

  async queryAgents(): Promise<AgentEntity[]> {
    this.logger.log('Querying all agents');
    const agents = await this.agentsRepository.findAll();
    this.logger.log(`Found ${agents.length} agents`);
    return agents;
  }

  async queryAgentById(id: string): Promise<AgentEntity | null> {
    this.logger.log(`Querying agent ${id}`);
    const agent = await this.agentsRepository.findById(id);
    this.logger.log(agent ? `Found agent ${agent.name}` : `Agent ${id} not found`);
    return agent;
  }

  async createAgent(data: AgentCreateData): Promise<AgentEntity> {
    this.logger.log(`Creating agent: ${data.name}`);
    const agent = this.agentsRepository.createAgentDraft({
      name: data.name,
      description: data.description,
      systemPrompt: data.systemPrompt,
      temperature: data.temperature,
      maxTokens: data.maxTokens,
      topP: data.topP,
      presencePenalty: data.presencePenalty,
      frequencyPenalty: data.frequencyPenalty,
    });

    if (data.modelId) {
      const [model] = await this.modelsContract.findById(data.modelId);
      if (model) agent.model = model;
    }

    if (data.skillIds?.length) {
      agent.skills = await this.skillsContract.findByIds(data.skillIds);
    }

    const saved = await this.agentsRepository.saveAgent(agent);

    if (data.toolPermissions?.length) {
      await this.agentsRepository.saveToolPermissions(
        data.toolPermissions.map((tp) => ({
          agentId: saved.id,
          toolId: tp.toolId,
          needsApproval: tp.needsApproval,
        })),
      );
    }

    const result = await this.queryAgentById(saved.id);
    if (!result) {
      this.logger.error(`Failed to retrieve created agent ${saved.id}`);
      throw new AgentNotFoundError(saved.id);
    }
    this.logger.log(`Agent created successfully: ${result.id}`);
    return result;
  }

  async updateAgent(data: AgentUpdateData): Promise<AgentEntity | null> {
    this.logger.log(`Updating agent ${data.id}`);
    const agent = await this.agentsRepository.findById(data.id);
    if (!agent) {
      this.logger.warn(`Agent ${data.id} not found for update`);
      return null;
    }

    if (data.name !== undefined) agent.name = data.name;
    if (data.description !== undefined) agent.description = data.description;
    if (data.systemPrompt !== undefined) agent.systemPrompt = data.systemPrompt;
    if (data.temperature !== undefined) agent.temperature = data.temperature;
    if (data.maxTokens !== undefined) agent.maxTokens = data.maxTokens;
    if (data.topP !== undefined) agent.topP = data.topP;
    if (data.presencePenalty !== undefined) agent.presencePenalty = data.presencePenalty;
    if (data.frequencyPenalty !== undefined) agent.frequencyPenalty = data.frequencyPenalty;

    if (data.modelId !== undefined) {
      if (data.modelId === null) {
        agent.model = undefined;
      } else {
        const [model] = await this.modelsContract.findById(data.modelId);
        agent.model = model ?? undefined;
      }
    }

    if (data.skillIds !== undefined) {
      agent.skills = data.skillIds.length ? await this.skillsContract.findByIds(data.skillIds) : [];
    }

    await this.agentsRepository.saveAgent(agent);

    if (data.toolPermissions !== undefined) {
      await this.agentsRepository.deleteToolPermissionsByAgent(data.id);
      if (data.toolPermissions.length) {
        await this.agentsRepository.saveToolPermissions(
          data.toolPermissions.map((tp) => ({
            agentId: data.id,
            toolId: tp.toolId,
            needsApproval: tp.needsApproval,
          })),
        );
      }
    }

    const result = await this.queryAgentById(data.id);
    this.logger.log(`Agent ${data.id} updated successfully`);
    return result;
  }

  async deleteAgent(id: string): Promise<void> {
    this.logger.log(`Deleting agent ${id}`);
    const agent = await this.agentsRepository.findByIdBare(id);
    if (!agent) {
      this.logger.warn(`Agent ${id} not found for deletion`);
      return;
    }
    await this.agentsRepository.deleteToolPermissionsByAgent(id);
    await this.agentsRepository.removeAgent(agent);
    this.logger.log(`Agent ${id} deleted successfully`);
  }
}
