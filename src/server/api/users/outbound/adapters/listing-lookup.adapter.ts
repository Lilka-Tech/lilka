import { Injectable } from '@nestjs/common';
import { ListingLookupContract } from '../../domain/contracts/listing-lookup.contract';

/** Marketplace listings moved out of the platform API; seller profiles no longer count local listings. */
@Injectable()
export class ListingLookupAdapter extends ListingLookupContract {
  async countPublishedBySeller(_sellerId: string): Promise<number> {
    return 0;
  }
}
