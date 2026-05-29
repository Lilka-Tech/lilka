import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { Entity, PrimaryGeneratedColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

const GitStatusEntrySchema = z.object({
  path: z.string(),
  originalPath: z.string().optional(),
  indexStatus: z.string(),
  workStatus: z.string(),
  staged: z.boolean(),
  unstaged: z.boolean(),
  ignored: z.boolean(),
});

export type GitStatusEntry = z.infer<typeof GitStatusEntrySchema>;

@Entity()
export class GitStatusEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'text' }, z.string())
  cwd!: string;

  @ZodColumn({}, z.string())
  branch!: string;

  @ZodColumn({ default: false }, z.boolean().default(false))
  detached!: boolean;

  @ZodColumn({ type: 'text' }, z.string())
  root!: string;

  @ZodColumn({ type: 'json' }, z.array(GitStatusEntrySchema))
  entries!: GitStatusEntry[];

  @ZodColumn({ type: 'json' }, z.array(z.string()))
  ignoredPaths!: string[];
}
