import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserAccountsModule } from '../users/user-accounts.module';
import { ProjectEntity } from './domain/entities/project.entity';
import { ProjectMemberEntity } from './domain/entities/project-member.entity';
import { ProjectRepository } from './domain/repositories/project.repository';
import { CreateProjectUseCase } from './domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from './domain/use-cases/delete-project.use-case';
import { JoinProjectByInviteUseCase } from './domain/use-cases/join-project-by-invite.use-case';
import { ListMyProjectsUseCase } from './domain/use-cases/list-my-projects.use-case';
import { QueryProjectByIdUseCase } from './domain/use-cases/query-project-by-id.use-case';
import { SyncProjectUseCase } from './domain/use-cases/sync-project.use-case';
import { ProjectRouter } from './inbound/routers/project.router';
import { TypeOrmProjectRepository } from './outbound/adapters/typeorm-project.repository';

@Module({
  imports: [TypeOrmModule.forFeature([ProjectEntity, ProjectMemberEntity]), UserAccountsModule],
  providers: [
    ProjectRouter,
    { provide: ProjectRepository, useClass: TypeOrmProjectRepository },
    CreateProjectUseCase,
    ListMyProjectsUseCase,
    QueryProjectByIdUseCase,
    DeleteProjectUseCase,
    JoinProjectByInviteUseCase,
    SyncProjectUseCase,
  ],
})
export class ProjectsModule {}
