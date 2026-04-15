import { z } from 'zod';
import { ConfigModule } from '@nestjs/config';

export function generateConfigModule(schema: z.ZodObject<any>) {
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