import { z } from 'zod';

export const QueryEntityChangesInput = z.number();

export const QueryEntityChangesOutput = z.record(z.string(), z.number());
