import { Module } from '@nestjs/common';
import { AuthModule } from '@/server/api/auth/auth.module';
import { BillingModule } from '@/server/api/billing/billing.module';
import { TenancyModule } from '@/server/api/tenancy/tenancy.module';
import { AppRegistryService } from './domain/services/app-registry.service';
import { AppRegistryRouter } from './inbound/routers/app-registry.router';

@Module({
  imports: [AuthModule, BillingModule, TenancyModule],
  providers: [AppRegistryService, AppRegistryRouter],
  exports: [AppRegistryService],
})
export class AppRegistryModule {}
