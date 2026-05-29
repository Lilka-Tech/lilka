import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '../agencies/agencies.module';
import { AgentsModule } from '../agents/agents.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { AgencyLookupContract } from './domain/contracts/agency-lookup.contract';
import { AgentLookupContract } from './domain/contracts/agent-lookup.contract';
import { ConversationProjectContract } from './domain/contracts/conversation-project.contract';
import { ProjectSyncContract } from './domain/contracts/project-sync.contract';
import { ProjectEntity } from './domain/entities/project.entity';
import { ProjectRepository } from './domain/repositories/project.repository';
import { AddConversationToProjectUseCase } from './domain/use-cases/add-conversation-to-project.use-case';
import { CreateProjectUseCase } from './domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from './domain/use-cases/delete-project.use-case';
import { LinkAgencyToProjectUseCase } from './domain/use-cases/link-agency-to-project.use-case';
import { LinkAgentToProjectUseCase } from './domain/use-cases/link-agent-to-project.use-case';
import { QueryProjectByIdUseCase } from './domain/use-cases/query-project-by-id.use-case';
import { QueryProjectsUseCase } from './domain/use-cases/query-projects.use-case';
import { RemoveConversationFromProjectUseCase } from './domain/use-cases/remove-conversation-from-project.use-case';
import { SyncProjectsUseCase } from './domain/use-cases/sync-projects.use-case';
import { UnlinkAgencyFromProjectUseCase } from './domain/use-cases/unlink-agency-from-project.use-case';
import { UnlinkAgentFromProjectUseCase } from './domain/use-cases/unlink-agent-from-project.use-case';
import { UpdateProjectUseCase } from './domain/use-cases/update-project.use-case';
import { ProjectRouter } from './inbound/routers/project.router';
import { AgencyLookupAdapter } from './outbound/adapters/agency-lookup.adapter';
import { AgentLookupAdapter } from './outbound/adapters/agent-lookup.adapter';
import { ConversationProjectAdapter } from './outbound/adapters/conversation-project.adapter';
import { ProjectSyncApiAdapter } from './outbound/adapters/project-sync-api.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([ProjectEntity]), AgencyModule, AgentsModule, ConversationsModule],
  providers: [
    ProjectRouter,
    ProjectRepository,
    CreateProjectUseCase,
    QueryProjectsUseCase,
    QueryProjectByIdUseCase,
    UpdateProjectUseCase,
    DeleteProjectUseCase,
    LinkAgentToProjectUseCase,
    UnlinkAgentFromProjectUseCase,
    LinkAgencyToProjectUseCase,
    UnlinkAgencyFromProjectUseCase,
    AddConversationToProjectUseCase,
    RemoveConversationFromProjectUseCase,
    { provide: AgentLookupContract, useClass: AgentLookupAdapter },
    { provide: AgencyLookupContract, useClass: AgencyLookupAdapter },
    { provide: ConversationProjectContract, useClass: ConversationProjectAdapter },
    { provide: ProjectSyncContract, useClass: ProjectSyncApiAdapter },
    SyncProjectsUseCase,
  ],
  exports: [
    QueryProjectsUseCase,
    QueryProjectByIdUseCase,
    CreateProjectUseCase,
    UpdateProjectUseCase,
    DeleteProjectUseCase,
    LinkAgentToProjectUseCase,
    UnlinkAgentFromProjectUseCase,
    LinkAgencyToProjectUseCase,
    UnlinkAgencyFromProjectUseCase,
    AddConversationToProjectUseCase,
    RemoveConversationFromProjectUseCase,
  ],
})
export class ProjectsModule {}
