import type { z } from 'zod';
import type { CommandDto } from '../dtos/command.dto';

export type CommandCreateData = z.infer<typeof CommandDto.CreateInput>;
export type CommandUpdateData = z.infer<typeof CommandDto.UpdateInput>;
