import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '../tenancy/tenancy.module';
import { UserAccountsModule } from '../users/user-accounts.module';
import { AuthSessionEntity } from './domain/entities/auth-session.entity';
import { DesktopSignInEntity } from './domain/entities/desktop-sign-in.entity';
import { AuthSessionRepository } from './domain/repositories/auth-session.repository';
import { ApiAccessTokenService } from './domain/services/api-access-token.service';
import { DesktopSignInService } from './domain/services/desktop-sign-in.service';
import { GoogleIdTokenVerifierService } from './domain/services/google-id-token-verifier.service';
import { RefreshAuthSessionUseCase } from './domain/use-cases/refresh-auth-session.use-case';
import { SignInWithGoogleUseCase } from './domain/use-cases/sign-in-with-google.use-case';
import { SignOutUseCase } from './domain/use-cases/sign-out.use-case';
import { DesktopSignInController } from './inbound/controllers/desktop-sign-in.controller';
import { AuthRouter } from './inbound/routers/auth.router';
import { TypeOrmAuthSessionRepository } from './outbound/adapters/typeorm-auth-session.repository';

@Module({
  imports: [TypeOrmModule.forFeature([AuthSessionEntity, DesktopSignInEntity]), UserAccountsModule, TenancyModule],
  controllers: [DesktopSignInController],
  providers: [
    DesktopSignInService,
    AuthRouter,
    GoogleIdTokenVerifierService,
    ApiAccessTokenService,
    SignInWithGoogleUseCase,
    RefreshAuthSessionUseCase,
    SignOutUseCase,
    { provide: AuthSessionRepository, useClass: TypeOrmAuthSessionRepository },
  ],
  exports: [ApiAccessTokenService, GoogleIdTokenVerifierService],
})
export class AuthModule {}
