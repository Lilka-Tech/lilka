export const AGENT_PROMPT_VARIABLES = ['event.name', 'prompt', 'tool.output', 'conversation.id'] as const;

const variablePattern = /\{\{\s*([^{}]+?)\s*\}\}/g;

export function validateAgentPromptTemplate(template: string): boolean {
  if (template.length > 100_000) return false;
  const withoutVariables = template.replace(variablePattern, (_, variable: string) =>
    AGENT_PROMPT_VARIABLES.includes(variable.trim() as (typeof AGENT_PROMPT_VARIABLES)[number]) ? '' : '{{invalid}}',
  );
  return !withoutVariables.includes('{{') && !withoutVariables.includes('}}');
}

export function resolveAgentPromptTemplate(
  template: string,
  context: { name: string; prompt?: string; toolOutput?: unknown; conversationId?: string },
): string {
  if (!validateAgentPromptTemplate(template)) throw new Error('HOOK_AGENT_PROMPT_VARIABLE_UNSUPPORTED');
  const toolOutput =
    typeof context.toolOutput === 'string'
      ? context.toolOutput
      : context.toolOutput && typeof context.toolOutput === 'object' && 'output' in context.toolOutput
        ? String((context.toolOutput as { output?: unknown }).output ?? '')
        : '';
  return template.replace(variablePattern, (_, variable: string) => {
    const key = variable.trim();
    if (key === 'event.name') return context.name;
    if (key === 'prompt') return context.prompt ?? '';
    if (key === 'tool.output') return toolOutput;
    if (key === 'conversation.id') return context.conversationId ?? '';
    return '';
  });
}
