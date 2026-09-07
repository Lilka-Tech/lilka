import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { ToolPackArtifactV1 } from '@/server/shared/schemas/custom-tool.schema';

@Entity('custom_tool_pack')
@Index('IDX_custom_tool_pack_project_ref', ['projectId', 'ref'], {
  unique: true,
})
export class CustomToolPackEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') projectId!: string;
  @Column() ref!: string;
  @Column() name!: string;
  @Column({ type: 'text' }) description!: string;
  @Column() version!: string;
  @Column() digest!: string;
  @Column({ type: 'simple-json', nullable: true })
  artifact!: ToolPackArtifactV1 | null;
  @Column({ type: 'varchar', default: 'ready' }) status!: string;
  @Column({ type: 'simple-json', nullable: true }) origin!: Record<string, unknown> | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}

@Entity('custom_tool_revision')
@Index('IDX_custom_tool_revision_identity', ['projectId', 'toolRef', 'version', 'digest'], { unique: true })
export class CustomToolRevisionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') projectId!: string;
  @Column() toolRef!: string;
  @Column() version!: string;
  @Column() digest!: string;
  @Column({ type: 'simple-json' }) artifact!: Record<string, unknown>;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('custom_tool_secret')
@Index('IDX_custom_tool_secret_identity', ['projectId', 'toolRef', 'name'], {
  unique: true,
})
export class CustomToolSecretEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') projectId!: string;
  @Column() toolRef!: string;
  @Column() name!: string;
  @Column({ type: 'text' }) encryptedValue!: string;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}

@Entity('custom_tool_mcp_binding')
@Index('IDX_custom_tool_mcp_binding_identity', ['projectId', 'toolRef', 'requirementRef'], { unique: true })
export class CustomToolMcpBindingEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') projectId!: string;
  @Column() toolRef!: string;
  @Column() requirementRef!: string;
  @Column('uuid') mcpId!: string;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}

@Entity('custom_tool_approval')
@Index('IDX_custom_tool_approval_identity', ['projectId', 'toolRef', 'version', 'digest'], { unique: true })
export class CustomToolApprovalEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') projectId!: string;
  @Column() toolRef!: string;
  @Column() version!: string;
  @Column() digest!: string;
  @Column({ type: 'simple-json' }) permissions!: Record<string, unknown>;
  @CreateDateColumn() approvedAt!: Date;
}

@Entity('custom_tool_execution_trace')
@Index('IDX_custom_tool_execution_trace_project_tool', ['projectId', 'toolRef', 'createdAt'])
export class CustomToolExecutionTraceEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') projectId!: string;
  @Column() toolRef!: string;
  @Column() version!: string;
  @Column() digest!: string;
  @Column() executor!: string;
  @Column() enforcement!: 'enforced' | 'degraded';
  @Column({ type: 'varchar', default: 'agent' }) source!: 'agent' | 'workshop' | 'composition';
  @Column({ type: 'varchar', nullable: true }) actor!: string | null;
  @Column() status!: 'succeeded' | 'failed' | 'cancelled';
  @Column({ type: 'integer' }) durationMs!: number;
  @Column({ type: 'integer', default: 1 }) attempt!: number;
  @Column({ nullable: true }) nodeId!: string | null;
  @Column({ type: 'simple-json', nullable: true }) error!: Record<string, unknown> | null;
  @Column({ type: 'simple-json', nullable: true }) resultSummary!: Record<string, unknown> | null;
  @CreateDateColumn() createdAt!: Date;
}
