import { ForbiddenException, Injectable } from '@nestjs/common';
import { type CurrentApiUserContext, CurrentApiUserContract } from '../../domain/contracts/current-api-user.contract';
import { GetOrCreateUserUseCase } from '../../domain/use-cases/get-or-create-user.use-case';

@Injectable()
export class CurrentApiUserProvider extends CurrentApiUserContract {
  constructor(private readonly getOrCreateUserUseCase: GetOrCreateUserUseCase) {
    super();
  }

  async requireUserId(ctx: CurrentApiUserContext): Promise<string> {
    const userId = await this.resolveUserId(ctx);
    if (!userId) throw new ForbiddenException('Authentication required');
    return userId;
  }

  async optionalUserId(ctx: CurrentApiUserContext): Promise<string | null> {
    return this.resolveUserId(ctx);
  }

  private async resolveUserId(ctx: CurrentApiUserContext): Promise<string | null> {
    if (!ctx.externalIdentity) return null;
    const user = await this.getOrCreateUserUseCase.execute(ctx.externalIdentity, ctx.displayName, ctx.email, ctx.avatarUrl);
    return user.id;
  }
}
