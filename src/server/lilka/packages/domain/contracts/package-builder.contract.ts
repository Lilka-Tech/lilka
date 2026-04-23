import type { LilkaPackage } from '../types/package.types';

export abstract class PackageBuilderContract {
  abstract buildAgencyPackage(id: string, semver: string): Promise<LilkaPackage>;
  abstract buildAgentPackage(id: string, semver: string): Promise<LilkaPackage>;
  abstract buildSkillPackage(id: string, semver: string): Promise<LilkaPackage>;
}
