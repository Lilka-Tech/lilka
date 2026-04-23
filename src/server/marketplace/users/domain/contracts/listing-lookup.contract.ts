export abstract class ListingLookupContract {
  abstract countPublishedBySeller(sellerId: string): Promise<number>;
}
