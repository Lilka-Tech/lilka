import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserProfileServiceContract } from './domain/contracts/user-profile-service.contract';
import { UserProfileEntity } from './domain/entities/user-profile.entity';
import { UserProfileRepository } from './domain/repositories/user-profile.repository';
import { UserProfileService } from './domain/services/user-profile.service';
import { UserProfileFormatter } from './inbound/formatters/user-profile.formatter';
import { UserProfileRouter } from './inbound/routers/user-profile.router';
import { UserProfileAdapter } from './outbound/adapters/user-profile.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([UserProfileEntity])],
  providers: [
    UserProfileRepository,
    UserProfileRouter,
    UserProfileService,
    UserProfileAdapter,
    UserProfileFormatter,
    {
      provide: UserProfileServiceContract,
      useClass: UserProfileAdapter,
    },
  ],
  exports: [UserProfileService, UserProfileServiceContract],
})
export class UserProfileModule {}
