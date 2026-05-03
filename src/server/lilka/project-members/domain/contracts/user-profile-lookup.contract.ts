export abstract class UserProfileLookupContract {
  abstract findUserById(id: string): Promise<{ id: string; name?: string | null } | null>;
}
