import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';
import type { AppearanceIconAssetHydrationInput } from '../dtos/appearance.dto';

export abstract class AppearanceInstalledAssetHydratorContract {
  abstract hydrate(input: AppearanceIconAssetHydrationInput): Promise<ResolvedIcon>;
}
