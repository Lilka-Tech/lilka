import type { z } from 'zod';
import type { AgencyDto } from '../dtos/agency.dto';

/**
 * Internal agency domain types derived from Zod input DTOs. Extracted from
 * use-cases / services to keep those files focused on behavior.
 */
export type AgencyCreateData = z.infer<typeof AgencyDto.CreateInput>;
export type AgencyUpdateData = z.infer<typeof AgencyDto.UpdateInput>;
