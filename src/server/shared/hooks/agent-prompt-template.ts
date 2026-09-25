export const AGENT_PROMPT_VARIABLES = ['event.name'] as const;

const variablePattern = /\{\{\s*([^{}]+?)\s*\}\}/g;

export function validateAgentPromptTemplate(template: string): boolean {
  if (template.length > 100_000) return false;
  const withoutVariables = template.replace(variablePattern, (_, variable: string) =>
    AGENT_PROMPT_VARIABLES.includes(variable.trim() as (typeof AGENT_PROMPT_VARIABLES)[number]) ? '' : '{{invalid}}',
  );
  return !withoutVariables.includes('{{') && !withoutVariables.includes('}}');
}

export function resolveAgentPromptTemplate(template: string, event: { name: string }): string {
  if (!validateAgentPromptTemplate(template)) throw new Error('HOOK_AGENT_PROMPT_VARIABLE_UNSUPPORTED');
  return template.replace(variablePattern, (_, variable: string) => (variable.trim() === 'event.name' ? event.name : ''));
}
