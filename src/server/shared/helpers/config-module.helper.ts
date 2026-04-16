import { ConfigModule } from '@nestjs/config';
import { z } from 'zod';

export class ConfigModuleHelper {
  static generate(schema: z.ZodType<Record<string, unknown>>) {
    return ConfigModule.forRoot({
      isGlobal: true,
      validate: (config) => {
        const parsed = schema.safeParse(config);

        if (!parsed.success) {
          throw new Error(parsed.error.message);
        }

        return parsed.data;
      },
    });
  }
}
