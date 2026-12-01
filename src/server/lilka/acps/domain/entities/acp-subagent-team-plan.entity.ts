import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Persisted ACP team plan for a leader conversation. */
@Entity('acp_subagent_team_plan')
export class AcpSubagentTeamPlanEntity {
  @PrimaryColumn('varchar') leaderConversationId!: string;
  @Column('text') plan!: string;
}
