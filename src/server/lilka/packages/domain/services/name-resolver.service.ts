import { Injectable } from '@nestjs/common';

export interface NameLookupRepository {
  findOne(opts: { where: { name: string } }): Promise<unknown>;
}

@Injectable()
export class NameResolverService {
  async resolveUniqueName(name: string, repo: NameLookupRepository): Promise<string> {
    const existing = await repo.findOne({ where: { name } });
    if (!existing) return name;

    let suffix = 1;
    let candidate = `${name} (imported)`;
    while (await repo.findOne({ where: { name: candidate } })) {
      suffix++;
      candidate = `${name} (imported ${suffix})`;
    }
    return candidate;
  }
}
