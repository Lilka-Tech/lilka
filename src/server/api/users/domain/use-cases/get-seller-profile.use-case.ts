import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ListingLookupContract } from '../contracts/listing-lookup.contract';
import type { UserEntity } from '../entities/user.entity';
import { UserRepository } from '../repositories/user.repository';

@Injectable()
export class GetSellerProfileUseCase {
  constructor(
    @InjectPinoLogger(GetSellerProfileUseCase.name)
    private readonly logger: PinoLogger,
    private readonly userRepository: UserRepository,
    private readonly listingLookup: ListingLookupContract,
  ) {}

  async execute(sellerId: string): Promise<UserEntity & { listingsCount: number }> {
    this.logger.info(`Fetching seller profile id=${sellerId}`);
    const user = await this.userRepository.findById(sellerId);
    if (!user) throw new NotFoundException('Seller not found');
    const listingsCount = await this.listingLookup.countPublishedBySeller(user.id);
    this.logger.info(`Seller profile found id=${sellerId} listings=${listingsCount}`);
    return { ...user, listingsCount };
  }
}
