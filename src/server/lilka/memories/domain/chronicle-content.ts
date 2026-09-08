import { z } from 'zod';

export const ChronicleEntriesSchema = z
  .array(
    z
      .object({
        kind: z.enum(['event', 'decision', 'outcome', 'pending']),
        text: z.string().trim().min(1).max(4000),
        sourceIds: z.array(z.string().uuid()).min(1).max(100),
      })
      .strict(),
  )
  .max(100)
  .refine((entries) => JSON.stringify(entries).length <= 100_000, 'Chronicle entries exceed the text budget');
export type ChronicleEntry = z.infer<typeof ChronicleEntriesSchema>[number];
