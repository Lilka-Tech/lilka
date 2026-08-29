import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TigCheckpointEntity } from './domain/entities/tig-checkpoint.entity';
import { TigFilesystemContract } from './domain/contracts/tig-filesystem.contract';
import { TigPrivateGitContract } from './domain/contracts/tig-private-git.contract';
import { TigGitOperationEntity } from './domain/entities/tig-git-operation.entity';
import { TigRootMemberEntity } from './domain/entities/tig-root-member.entity';
import { TigRootEntity } from './domain/entities/tig-root.entity';
import { TigSessionEntity } from './domain/entities/tig-session.entity';
import { TigRootPreferenceEntity } from './domain/entities/tig-root-preference.entity';
import { TigCheckpointService } from './domain/services/tig-checkpoint.service';
import { GitMutationGrantService } from './domain/services/git-mutation-grant.service';
import { TigGitGatewayService } from './domain/services/tig-git-gateway.service';
import { TigRootService } from './domain/services/tig-root.service';
import { TigSessionProvisioningService } from './domain/services/tig-session-provisioning.service';
import { TigIntegrationService } from './domain/services/tig-integration.service';
import { TigWorkspaceLayoutService } from './domain/services/tig-workspace-layout.service';
import { TigGitOperationCatalogService } from './domain/services/tig-git-operation-catalog.service';
import { TigPrivateRefRetentionService } from './domain/services/tig-private-ref-retention.service';
import { TigRouter } from './inbound/routers/tig.router';
import { TigMigrationSeed } from './outbound/seed/tig-migration.seed';
import { GitTigPrivateAdapter } from './outbound/adapters/git-tig-private.adapter';
import { LocalTigFilesystemAdapter } from './outbound/adapters/local-tig-filesystem.adapter';
import { TigStartupRecoveryService } from './outbound/services/tig-startup-recovery.service';
import { TigReadinessService } from './domain/services/tig-readiness.service';
import { TigManifestDriverService } from './domain/services/tig-manifest-driver.service';
import { TigScopeWorkspaceService } from './domain/services/tig-scope-workspace.service';
import { TigWorkspaceGitReaderService } from './domain/services/tig-workspace-git-reader.service';

const entities = [TigRootEntity, TigRootMemberEntity, TigRootPreferenceEntity, TigSessionEntity, TigCheckpointEntity, TigGitOperationEntity, ChangeScopeEntity, ProjectEntity];

@Module({
  imports: [TypeOrmModule.forFeature(entities)],
  providers: [
    TigRouter,
    TigRootService,
    TigCheckpointService,
    TigSessionProvisioningService,
    TigIntegrationService,
    TigWorkspaceLayoutService,
    TigGitOperationCatalogService,
    TigPrivateRefRetentionService,
    GitMutationGrantService,
    TigGitGatewayService,
    TigMigrationSeed,
    TigStartupRecoveryService,
    TigReadinessService,
    TigManifestDriverService,
    TigScopeWorkspaceService,
    TigWorkspaceGitReaderService,
    LocalTigFilesystemAdapter,
    GitTigPrivateAdapter,
    { provide: TigFilesystemContract, useExisting: LocalTigFilesystemAdapter },
    { provide: TigPrivateGitContract, useExisting: GitTigPrivateAdapter },
  ],
  exports: [
    TigRootService,
    TigCheckpointService,
    TigSessionProvisioningService,
    TigIntegrationService,
    TigWorkspaceLayoutService,
    TigGitOperationCatalogService,
    GitMutationGrantService,
    TigGitGatewayService,
    TigFilesystemContract,
    TigPrivateGitContract,
    TigReadinessService,
    TigManifestDriverService,
    TigScopeWorkspaceService,
    TigWorkspaceGitReaderService,
  ],
})
export class TigModule {}
