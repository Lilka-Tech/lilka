export abstract class CoworkUserProfileContract {
  abstract getCurrentUserProfileId(): Promise<string>;
}
