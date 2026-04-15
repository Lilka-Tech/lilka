export interface NameLookupRepository {
  findOne(opts: { where: { name: string } }): Promise<unknown>;
}
