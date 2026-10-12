const HOOK_TEMPLATE_VARIABLES = ['event.name', 'prompt', 'tool.output', 'conversation.id'] as const;

const variablePattern = /\{\{\s*([^{}]+?)\s*\}\}/g;

export function validateHookActionTemplate(template: string): boolean {
  if (template.length > 100_000) return false;
  const withoutVariables = template.replace(variablePattern, (_, variable: string) =>
    HOOK_TEMPLATE_VARIABLES.includes(variable.trim() as (typeof HOOK_TEMPLATE_VARIABLES)[number]) ? '' : '{{invalid}}',
  );
  return !withoutVariables.includes('{{') && !withoutVariables.includes('}}');
}

export function resolveHookActionTemplate(
  template: string,
  context: {
    eventName: string;
    prompt?: string;
    toolOutput?: unknown;
    conversationId?: string;
  },
): string {
  if (!validateHookActionTemplate(template)) throw new Error('HOOK_ACTION_TEMPLATE_UNSUPPORTED');
  const toolOutputText = extractToolOutputText(context.toolOutput);
  return template.replace(variablePattern, (_, variable: string) => {
    const key = variable.trim();
    if (key === 'event.name') return context.eventName;
    if (key === 'prompt') return context.prompt ?? '';
    if (key === 'tool.output') return toolOutputText;
    if (key === 'conversation.id') return context.conversationId ?? '';
    return '';
  });
}

function extractToolOutputText(toolOutput: unknown): string {
  if (typeof toolOutput === 'string') return toolOutput;
  if (toolOutput && typeof toolOutput === 'object' && 'output' in toolOutput) {
    const output = (toolOutput as { output?: unknown }).output;
    if (typeof output === 'string') return output;
  }
  return typeof toolOutput === 'undefined' ? '' : JSON.stringify(toolOutput);
}
