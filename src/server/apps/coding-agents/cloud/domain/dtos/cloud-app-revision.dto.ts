import { z } from 'zod';

const id = z.uuid();
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const identifier = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/);
export const CloudAppFilePathSchema = z
  .string()
  .max(512)
  .refine((value) => value.split('/').every((segment) => segment !== '.' && segment !== '..' && /^[a-zA-Z0-9_.-]+$/.test(segment)));
export const CloudAppFileSchema = z.strictObject({ path: CloudAppFilePathSchema, checksum: digest });
const agency = z.strictObject({ name: identifier, deploymentRevisionId: id });
const configKey = identifier.refine((key) => !/(secret|token|password|credential|api[_-]?key)/i.test(key));
const configValue = z.union([z.string().max(2048), z.number(), z.boolean()]);
const module = z.strictObject({ name: identifier, versionId: id, configuration: z.record(configKey, configValue).default({}) });

export const CloudModulePublishSchema = z.strictObject({
  projectId: id,
  name: identifier,
  files: z.array(CloudAppFileSchema).min(1).max(100),
  parameters: z.record(configKey, z.enum(['string', 'number', 'boolean'])),
});
export type CloudModulePublishInput = z.infer<typeof CloudModulePublishSchema>;
const secret = z.strictObject({ name: z.string().regex(/^[A-Z][A-Z0-9_]{1,127}$/), secretId: id });

export const CloudAppRevisionInputSchema = z.strictObject({
  appId: id,
  files: z.array(CloudAppFileSchema).min(1).max(1000),
  agencies: z.array(agency).min(1).max(100),
  modules: z.array(module).max(100),
  secrets: z.array(secret).max(100),
});
export type CloudAppRevisionInput = z.infer<typeof CloudAppRevisionInputSchema>;
