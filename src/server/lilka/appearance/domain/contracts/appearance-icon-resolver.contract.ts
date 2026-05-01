import type { ResolvedIcon, ResolveIconInput, ResolveIconsInput } from '@/server/shared/schemas/appearance-schemas';

export abstract class AppearanceIconResolverContract {
  abstract resolveIcon(input: ResolveIconInput): Promise<ResolvedIcon>;
  abstract resolveIcons(input: ResolveIconsInput): Promise<ResolvedIcon[]>;
}
