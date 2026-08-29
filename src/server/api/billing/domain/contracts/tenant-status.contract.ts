export abstract class TenantStatusContract {
  abstract isActive(tenantId: string): Promise<boolean>;
}
