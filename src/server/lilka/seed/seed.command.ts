import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SeedModule } from './seed.module';
import { SEEDERS_TOKEN, type Seeder, type SeedOptions, type SeedScope } from './seed.types';

const VALID_SCOPES: Exclude<SeedScope, null>[] = ['users', 'skills', 'agents', 'agencies', 'marketplace'];

export class SeedArgsParser {
  static parse(argv: string[]): SeedOptions {
    let only: SeedScope = null;
    let clear = false;

    for (const arg of argv) {
      if (arg === '--clear') {
        clear = true;
        continue;
      }
      const onlyMatch = arg.match(/^--only=(.+)$/);
      if (onlyMatch) {
        const scope = onlyMatch[1];
        if (!VALID_SCOPES.includes(scope as Exclude<SeedScope, null>)) {
          throw new Error(`Invalid --only value: "${scope}". Valid scopes: ${VALID_SCOPES.join(', ')}`);
        }
        only = scope as SeedScope;
      }
    }

    return { only, clear };
  }
}

async function main() {
  const options = SeedArgsParser.parse(process.argv.slice(2));
  const logger = new Logger('Seed');
  logger.log(`Opções: ${JSON.stringify(options)}`);

  const app = await NestFactory.createApplicationContext(SeedModule, {
    logger: ['error', 'warn', 'log'],
  });

  const seeders = app.get<Seeder[]>(SEEDERS_TOKEN);
  const seedersToRun = options.only ? seeders.filter((s) => s.scope === options.only) : seeders;

  for (const seeder of seedersToRun) {
    if (options.clear) {
      logger.log(`[clear] ${seeder.name}`);
      await seeder.clear();
    }
    logger.log(`[run] ${seeder.name}`);
    await seeder.run();
  }

  await app.close();
  logger.log('Seed completo.');
}

// @ts-expect-error import.meta.main is provided by Bun at runtime
if (import.meta.main) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
