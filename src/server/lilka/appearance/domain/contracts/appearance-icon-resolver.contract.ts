import type { ResolvedIcon, ResolveIconInput } from '@/server/shared/schemas/appearance-schemas';

export abstract class AppearanceIconResolverContract {
  abstract resolveIcon(input: ResolveIconInput): Promise<ResolvedIcon>;
}
