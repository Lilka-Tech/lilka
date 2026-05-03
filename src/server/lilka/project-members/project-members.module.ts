import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { ProjectAuthorizationModule } from '../project-authorization/project-authorization.module';
import { ProjectMemberLookupContract } from '../project-authorization/domain/contracts/project-member-lookup.contract';
import { UserProfileModule } from '../user-profile/user-profile.module';
import { UserProfileLookupContract } from './domain/contracts/user-profile-lookup.contract';
import { ProjectMemberEntity } from './domain/entities/project-member.entity';
import { ProjectMemberRepository } from './domain/repositories/project-member.repository';
import { AddMemberUseCase } from './domain/use-cases/add-member.use-case';
import { ChangeMemberRoleUseCase } from './domain/use-cases/change-member-role.use-case';
import { FindMemberUseCase } from './domain/use-cases/find-member.use-case';
import { QueryProjectMembersUseCase } from './domain/use-cases/query-project-members.use-case';
import { RemoveMemberUseCase } from './domain/use-cases/remove-member.use-case';
import { ProjectMemberFormatter } from './inbound/formatters/project-member.formatter';
import { ProjectMemberRouter } from './inbound/routers/project-member.router';
import { ProjectMemberLookupAdapter } from './outbound/adapters/project-member-lookup.adapter';
import { UserProfileLookupAdapter } from './outbound/adapters/user-profile-lookup.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([ProjectMemberEntity]), ProjectAuthorizationModule, UserProfileModule],
  providers: [
    ProjectMemberRouter,
    ProjectMemberRepository,
    AddMemberUseCase,
    RemoveMemberUseCase,
    ChangeMemberRoleUseCase,
    QueryProjectMembersUseCase,
    FindMemberUseCase,
    ProjectMemberFormatter,
    DomainErrorMapper,
    { provide: UserProfileLookupContract, useClass: UserProfileLookupAdapter },
    { provide: ProjectMemberLookupContract, useClass: ProjectMemberLookupAdapter },
  ],
  exports: [
    AddMemberUseCase,
    RemoveMemberUseCase,
    ChangeMemberRoleUseCase,
    QueryProjectMembersUseCase,
    FindMemberUseCase,
    ProjectMemberLookupContract,
  ],
})
export class ProjectMembersModule {}
