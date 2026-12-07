import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecretVaultJournalEntity } from '@/server/api/shared/secrets/entities/secret-vault-journal.entity';
import { createConfiguredSecretVault } from '@/server/api/shared/secrets/secret-vault.factory';
import { SecretVaultPort } from '@/server/api/shared/secrets/secret-vault.service';
import { SecretVaultJournalService } from '@/server/api/shared/secrets/secret-vault-journal.service';
import { BillingModule } from '../billing/billing.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { UserAccountsModule } from '../users/user-accounts.module';
import { ProjectEntity } from './domain/entities/project.entity';
import { ProjectInviteEntity } from './domain/entities/project-invite.entity';
import { ProjectMemberEntity } from './domain/entities/project-member.entity';
import { ProjectSecretAuditEventEntity } from './domain/entities/project-secret-audit-event.entity';
import { ProjectSecretMetadataEntity } from './domain/entities/project-secret-metadata.entity';
import { SecretShareEntity } from './domain/entities/secret-share.entity';
import { ProjectRepository } from './domain/repositories/project.repository';
import { SecretShareRepository } from './domain/repositories/secret-share.repository';
import { ProjectMembershipService } from './domain/services/project-membership.service';
import { ProjectSecretService } from './domain/services/project-secret.service';
import { SecretShareService } from './domain/services/secret-share.service';
import { CreateProjectUseCase } from './domain/use-cases/create-project.use-case';
import { CreateProjectInviteUseCase } from './domain/use-cases/create-project-invite.use-case';
import { DeleteProjectUseCase } from './domain/use-cases/delete-project.use-case';
import { JoinProjectByInviteUseCase } from './domain/use-cases/join-project-by-invite.use-case';
import { ListMyProjectsUseCase } from './domain/use-cases/list-my-projects.use-case';
import { ListProjectInvitesUseCase } from './domain/use-cases/list-project-invites.use-case';
import { ListProjectMembersUseCase } from './domain/use-cases/list-project-members.use-case';
import { ManageProjectMemberUseCase } from './domain/use-cases/manage-project-member.use-case';
import { QueryProjectByIdUseCase } from './domain/use-cases/query-project-by-id.use-case';
import { RevokeProjectInviteUseCase } from './domain/use-cases/revoke-project-invite.use-case';
import { RotateProjectInviteUseCase } from './domain/use-cases/rotate-project-invite.use-case';
import { SyncProjectUseCase } from './domain/use-cases/sync-project.use-case';
import { ProjectRouter } from './inbound/routers/project.router';
import { ProjectSecretRouter } from './inbound/routers/project-secret.router';
import { TypeOrmProjectRepository } from './outbound/adapters/typeorm-project.repository';
import { TypeOrmSecretShareRepository } from './outbound/adapters/typeorm-secret-share.repository';

// The circular module dependencies nestjs-doctor reports here originate from the lilka ProjectsModule
// (merged by class name): ProjectsModule <-> AgencyModule/AgentsModule/CommandsModule are resolved with
// NestJS forwardRef(), the framework's sanctioned mechanism for necessary module cycles. This api
// ProjectsModule itself imports no such modules.
// nestjs-doctor-ignore-next-line architecture/no-circular-module-deps
@Module({
  imports: [
    TypeOrmModule.forFeature([
      SecretVaultJournalEntity,
      ProjectEntity,
      ProjectMemberEntity,
      ProjectInviteEntity,
      ProjectSecretMetadataEntity,
      ProjectSecretAuditEventEntity,
      SecretShareEntity,
    ]),
    UserAccountsModule,
    TenancyModule,
    BillingModule,
  ],
  providers: [
    ProjectRouter,
    ProjectSecretRouter,
    { provide: ProjectRepository, useClass: TypeOrmProjectRepository },
    { provide: SecretShareRepository, useClass: TypeOrmSecretShareRepository },
    { provide: SecretVaultPort, useFactory: createConfiguredSecretVault },
    ProjectMembershipService,
    ProjectSecretService,
    SecretVaultJournalService,
    {
      provide: SecretShareService,
      useFactory: (shares: SecretShareRepository, secrets: ProjectSecretService) => new SecretShareService(shares, secrets),
      inject: [SecretShareRepository, ProjectSecretService],
    },
    CreateProjectUseCase,
    CreateProjectInviteUseCase,
    RevokeProjectInviteUseCase,
    RotateProjectInviteUseCase,
    ListProjectMembersUseCase,
    ListProjectInvitesUseCase,
    ManageProjectMemberUseCase,
    ListMyProjectsUseCase,
    QueryProjectByIdUseCase,
    DeleteProjectUseCase,
    JoinProjectByInviteUseCase,
    SyncProjectUseCase,
  ],
  exports: [ProjectRepository, ProjectMembershipService],
})
export class ProjectsModule {}
