import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserProfileEntity } from './domain/entities/user-profile.entity';
import { UserProfileService } from './domain/services/user-profile.service';
import { UserProfileRouter } from './inbound/routers/user-profile.router';

@Module({
  imports: [TypeOrmModule.forFeature([UserProfileEntity])],
  providers: [UserProfileRouter, UserProfileService],
  exports: [UserProfileService],
})
export class UserProfileModule {}
