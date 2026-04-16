export abstract class NameLookupRepositoryContract {
  abstract findOne(opts: { where: { name: string } }): Promise<unknown>;
}
