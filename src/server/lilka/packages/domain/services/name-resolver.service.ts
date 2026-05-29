import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { NameLookupRepositoryContract } from '../contracts/name-lookup-repository.contract';

@Injectable()
export class NameResolverService {
  constructor(
    @InjectPinoLogger(NameResolverService.name)
    private readonly logger: PinoLogger,
  ) {}

  async resolveUniqueName(name: string, repo: NameLookupRepositoryContract): Promise<string> {
    this.logger.info(`input=name="${name}"`);
    const existing = await repo.findOne({ where: { name } });
    if (!existing) {
      this.logger.info(`completed name="${name}"`);
      return name;
    }

    let suffix = 1;
    let candidate = `${name} (imported)`;
    while (await repo.findOne({ where: { name: candidate } })) {
      suffix++;
      candidate = `${name} (imported ${suffix})`;
    }
    this.logger.info(`completed name="${candidate}" (renamed)`);
    return candidate;
  }
}
