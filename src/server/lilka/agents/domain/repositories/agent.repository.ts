import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial, In, QueryDeepPartialEntity, Repository } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';

export abstract class AgentRepository {
  abstract findAllAgents(): Promise<AgentEntity[]>;
  abstract findAgentById(id: UUID): Promise<AgentEntity>;
  abstract findAgentsByIds(ids: UUID[]): Promise<AgentEntity[]>;
  abstract createAgent(agent: DeepPartial<AgentEntity>): Promise<AgentEntity>;
  abstract deleteAgent(id: UUID): Promise<AgentEntity>;
  abstract updateAgent(id: UUID, data: DeepPartial<AgentEntity>): Promise<AgentEntity>;
}
