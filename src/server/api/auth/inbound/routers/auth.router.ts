import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Router } from 'nestjs-trpc';
import { RefreshAuthSessionUseCase } from '../../domain/use-cases/refresh-auth-session.use-case';
import { SignInWithGoogleUseCase } from '../../domain/use-cases/sign-in-with-google.use-case';
import { SignOutUseCase } from '../../domain/use-cases/sign-out.use-case';
import {
  AuthSessionResponseSchema,
  type RefreshAuthSessionInput,
  RefreshAuthSessionInputSchema,
  type SignInWithGoogleInput,
  SignInWithGoogleInputSchema,
  type SignOutInput,
  SignOutInputSchema,
  SignOutResponseSchema,
} from '../dtos/auth.dto';

@Router()
export class AuthRouter {
  constructor(
    @InjectPinoLogger(AuthRouter.name)
    private readonly logger: PinoLogger,
    private readonly signInWithGoogleUseCase: SignInWithGoogleUseCase,
    private readonly refreshAuthSessionUseCase: RefreshAuthSessionUseCase,
    private readonly signOutUseCase: SignOutUseCase,
  ) {}

  @Mutation({ input: SignInWithGoogleInputSchema, output: AuthSessionResponseSchema })
  async signInWithGoogle(@Input() input: SignInWithGoogleInput) {
    this.logger.info('Auth sign-in with Google requested');
    return this.signInWithGoogleUseCase.execute(input.idToken);
  }

  @Mutation({ input: RefreshAuthSessionInputSchema, output: AuthSessionResponseSchema })
  async refreshSession(@Input() input: RefreshAuthSessionInput) {
    this.logger.info('Auth refresh session requested');
    return this.refreshAuthSessionUseCase.execute(input.refreshToken);
  }

  @Mutation({ input: SignOutInputSchema, output: SignOutResponseSchema })
  async signOut(@Input() input: SignOutInput) {
    this.logger.info('Auth sign-out requested');
    await this.signOutUseCase.execute(input.refreshToken);
    return { success: true as const };
  }
}
