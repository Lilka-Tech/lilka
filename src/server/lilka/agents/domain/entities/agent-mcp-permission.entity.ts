import type { Relation } from 'typeorm';
import { Entity, ManyToOne, PrimaryColumn } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { McpEntity } from '@/server/lilka/mcp/domain/entities/mcp.entity';

@Entity('agent_mcp_permission')
export class AgentMcpPermissionEntity {
  @PrimaryColumn()
  agentId!: string;

  @PrimaryColumn()
  mcpId!: string;

  @ManyToOne(() => AgentEntity, { onDelete: 'CASCADE' })
  agent!: Relation<AgentEntity>;

  @ManyToOne(() => McpEntity, { onDelete: 'CASCADE' })
  mcp!: Relation<McpEntity>;
}
