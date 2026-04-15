import type { Result } from '@/server/shared/helpers/result.helper';

export abstract class PackageServiceContract {
  abstract exportPackage(agencyId: string): Promise<Result<string>>;
  abstract importPackage(
    json: string,
    options?: { name?: string },
  ): Promise<Result<{ agencies: number; agents: number; skills: number }>>;
  abstract validatePackage(json: string): Promise<Result<{ valid: boolean; errors: string[] }>>;
}
