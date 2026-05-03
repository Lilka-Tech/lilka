export abstract class AgencyLookupContract {
  abstract findAgencyById(id: string): Promise<{ id: string } | null>;
}
