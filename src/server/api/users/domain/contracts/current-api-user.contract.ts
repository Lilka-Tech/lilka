export type CurrentApiUserContext = {
  externalIdentity: string | null;
  displayName: string;
  email: string;
  avatarUrl: string | null;
};

export abstract class CurrentApiUserContract {
  abstract requireUserId(ctx: CurrentApiUserContext): Promise<string>;
  abstract optionalUserId(ctx: CurrentApiUserContext): Promise<string | null>;
}
