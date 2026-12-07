import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserAccountsModule } from '../users/user-accounts.module';
import { CurrentTenantContract } from './domain/contracts/current-tenant.contract';
import { TenantEntity } from './domain/entities/tenant.entity';
import { TenantMemberEntity } from './domain/entities/tenant-member.entity';
import { TenantRepository } from './domain/repositories/tenant.repository';
import { CurrentTenantService } from './domain/services/current-tenant.service';
import { TenantRouter } from './inbound/routers/tenant.router';
import { TypeOrmTenantRepository } from './outbound/adapters/typeorm-tenant.repository';

@Module({
  imports: [TypeOrmModule.forFeature([TenantEntity, TenantMemberEntity]), UserAccountsModule],
  providers: [
    TenantRouter,
    CurrentTenantService,
    { provide: TenantRepository, useClass: TypeOrmTenantRepository },
    { provide: CurrentTenantContract, useExisting: CurrentTenantService },
  ],
  exports: [TenantRepository, CurrentTenantContract],
})
export class TenancyModule {}
