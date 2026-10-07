import type { CapabilityCatalogItem } from '@/server/lilka/tools/domain/types/capability-catalog.types';

export function capabilityActionProfile(
  item: Pick<CapabilityCatalogItem, 'name' | 'runtimeName' | 'origin' | 'parametersSchema' | 'protocolEffect'>,
): NonNullable<CapabilityCatalogItem['actionSurface']> {
  const name = item.runtimeName ?? item.name;
  const provider =
    item.origin === 'mcp'
      ? 'mcp'
      : item.origin === 'skill-runtime' || /skill/.test(name)
        ? 'skills'
        : item.protocolEffect === 'fs' || /^(file_|dir_|shell_cat$|cat$|shell_ls$)/.test(name)
          ? 'filesystem'
          : 'tools';
  if (provider === 'filesystem' && /^(file_read|shell_cat|cat|dir_list|shell_ls)$/.test(name))
    return { provider, mode: 'choice', generatedFields: [], discovery: 'required', systemOne: 'available_after_discovery' };
  if (provider === 'filesystem' && name === 'file_write')
    return { provider, mode: 'choice+generate', generatedFields: ['content'], discovery: 'required', systemOne: 'unavailable' };
  if (['search_tools', 'find_mcp', 'search_skills', 'read_skill'].includes(name))
    return { provider, mode: 'choice', generatedFields: [], discovery: 'required', systemOne: 'available_after_discovery' };
  const properties = item.parametersSchema?.properties;
  const generatedFields =
    properties && typeof properties === 'object'
      ? Object.entries(properties).flatMap(([key, field]) => {
          if (!field || typeof field !== 'object') return [key];
          if ('const' in field || 'default' in field || ('enum' in field && Array.isArray(field.enum)) || ('type' in field && field.type === 'boolean'))
            return [];
          return [key];
        })
      : [];
  return {
    provider,
    mode: generatedFields.length ? 'contextual' : 'choice',
    generatedFields,
    discovery: 'required',
    systemOne: generatedFields.length ? 'context_dependent' : 'available_after_discovery',
  };
}
