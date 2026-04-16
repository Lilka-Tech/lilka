import type { Result } from '@/server/shared/types/result-helper.type';

export abstract class ProviderServiceContract {
  abstract syncAllModels(): Promise<Result<{ synced: number; failed: Array<{ provider: string; error: string }> }>>;
}
