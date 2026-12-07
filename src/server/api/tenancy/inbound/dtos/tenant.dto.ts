import { z } from 'zod';

export const TenantOutputSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  type: z.enum(['personal', 'organization']),
  status: z.enum(['active', 'suspended', 'closed']),
  role: z.string(),
});
export const CreateOrganizationSchema = z.object({ name: z.string().trim().min(2).max(120) });
