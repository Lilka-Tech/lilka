import type { UserProfileRef } from '../types/user-profile-ref.type';

/**
 * Port for obtaining (or lazily creating) the current user profile so the
 * conversations module can provision agency tasks with a valid owner id.
 */
export abstract class UserProfileLookupContract {
  abstract getOrCreate(): Promise<UserProfileRef>;
}
