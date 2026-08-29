import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserAccountsModule } from '../users/user-accounts.module';
import { CurrentTenantContract } from './domain/contracts/current-tenant.contract';
import { TenantEntity } from './domain/entities/tenant.entity';
import { TenantAuditEventEntity } from './domain/entities/tenant-audit-event.entity';
import { TenantInviteEntity } from './domain/entities/tenant-invite.entity';
import { TenantMemberEntity } from './domain/entities/tenant-member.entity';
import { TenantRepository } from './domain/repositories/tenant.repository';
import { CurrentTenantService } from './domain/services/current-tenant.service';
import { TenantRouter } from './inbound/routers/tenant.router';
import { TypeOrmTenantRepository } from './outbound/adapters/typeorm-tenant.repository';

@Module({
  imports: [TypeOrmModule.forFeature([TenantEntity, TenantMemberEntity, TenantInviteEntity, TenantAuditEventEntity]), UserAccountsModule],
  providers: [
    TenantRouter,
    CurrentTenantService,
    { provide: CurrentTenantContract, useExisting: CurrentTenantService },
    { provide: TenantRepository, useClass: TypeOrmTenantRepository },
  ],
  exports: [CurrentTenantContract, TenantRepository],
})
export class TenancyModule {}
