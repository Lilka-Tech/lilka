export abstract class UserProfileQueryContract {
  abstract findCurrentProfileId(): Promise<string | null>;
}
