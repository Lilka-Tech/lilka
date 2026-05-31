import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CurrentApiUserContract } from './domain/contracts/current-api-user.contract';
import { UserEntity } from './domain/entities/user.entity';
import { UserRepository } from './domain/repositories/user.repository';
import { GetOrCreateUserUseCase } from './domain/use-cases/get-or-create-user.use-case';
import { CurrentApiUserProvider } from './inbound/providers/current-api-user.provider';
import { TypeOrmUserRepository } from './outbound/adapters/typeorm-user.repository';

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity])],
  providers: [
    GetOrCreateUserUseCase,
    CurrentApiUserProvider,
    { provide: CurrentApiUserContract, useExisting: CurrentApiUserProvider },
    { provide: UserRepository, useClass: TypeOrmUserRepository },
  ],
  exports: [CurrentApiUserContract, GetOrCreateUserUseCase, UserRepository],
})
export class UserAccountsModule {}
