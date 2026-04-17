import { Column, Entity, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';

/**
 * Minimal structural reference to an Agent required by this module and its
 * downstream consumers (packages export reads cmd.agent.name). Avoids a
 * cross-module domain import of AgentEntity — TypeORM resolves the relation
 * by entity-name string at runtime.
 */
interface AgentRef {
  id: string;
  name: string;
}

@Entity()
export class CommandEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column('text')
  description!: string;

  @ManyToOne('AgentEntity')
  agent!: Relation<AgentRef>;

  @Column('text', { nullable: true })
  inputTemplate?: string;
}
