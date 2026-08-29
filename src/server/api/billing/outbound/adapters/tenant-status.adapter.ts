import { Injectable } from '@nestjs/common';
import { TenantRepository } from '../../../tenancy/domain/repositories/tenant.repository';
import { TenantStatusContract } from '../../domain/contracts/tenant-status.contract';

@Injectable()
export class TenantStatusAdapter implements TenantStatusContract {
  constructor(private readonly tenants: TenantRepository) {}

  async isActive(tenantId: string): Promise<boolean> {
    return (await this.tenants.findTenant(tenantId))?.status === 'active';
  }
}
