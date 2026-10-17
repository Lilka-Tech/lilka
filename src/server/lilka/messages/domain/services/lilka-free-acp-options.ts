import type { AcpDiscoveryResult } from '../contracts/acp-stream.port';

/** The facade owns native model/mode choices; saved user options never enter this policy. */
export function lilkaFreeAcpOptions(discovery: Pick<AcpDiscoveryResult, 'configOptions' | 'modes'>): Record<string, string> {
  const result: Record<string, string> = {};
  const model = discovery.configOptions.find((option) => option.category === 'model' || option.id === 'model');
  if (!model) throw new Error('Este ACP não confirma um modelo gratuito. Lilka Free tentará o próximo recurso.');
  if (model) {
    const options = model.options ?? [];
    const free =
      options.find((option) => /default[-_ ]free|free[-_ ]default/i.test(`${option.value} ${option.name}`)) ??
      options.find((option) => /^(?:openrouter\/)?openrouter\/free$/.test(option.value)) ??
      options.find((option) => /(^|[:/_ -])free($|[ /_-])/i.test(`${option.value} ${option.name}`));
    if (!free) throw new Error('Este ACP não expõe uma opção gratuita. Lilka Free tentará o próximo recurso.');
    result[model.id] = free.value;
  }

  const mode = discovery.configOptions.find((option) => option.category === 'mode' || option.id === 'mode');
  if (mode) {
    const agent =
      mode.options?.find((option) => /^(agent|default[-_ ]agent)$/i.test(option.value)) ??
      mode.options?.find((option) => option.value === 'default') ??
      mode.options?.find((option) => /^(code|build)$/i.test(option.value));
    if (agent) result[mode.id] = agent.value;
  } else {
    const agent =
      discovery.modes?.availableModes.find((option) => /^(agent|default[-_ ]agent)$/i.test(option.id)) ??
      discovery.modes?.availableModes.find((option) => option.id === 'default') ??
      discovery.modes?.availableModes.find((option) => /^(code|build)$/i.test(option.id));
    if (agent) result.mode = agent.id;
  }
  return result;
}
