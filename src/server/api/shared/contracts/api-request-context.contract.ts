export interface ApiRequestContext {
  userId: string | null;
  externalIdentity: string | null;
  displayName: string;
  email: string;
  avatarUrl: string | null;
  tenantId: string | null;
}

export abstract class CurrentApiUserContract {
  abstract requireUserId(ctx: ApiRequestContext): Promise<string>;
  abstract optionalUserId(ctx: ApiRequestContext): Promise<string | null>;
}
