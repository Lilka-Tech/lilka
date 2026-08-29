import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';

export const BackgroundProcessTools: Record<string, ToolDefinition> = {
  check_process: {
    name: 'check_process',
    description:
      'Check the status of a background process. Returns the current status and, if the process has completed, its result. Use this for non-blocking polling of background work.',
    group: 'ai',
    persist: false,
    parametersSchema: {
      type: 'object',
      properties: {
        processId: { type: 'string', description: 'The process ID returned when the background process was started.' },
      },
      required: ['processId'],
    },
  },
  await_process: {
    name: 'await_process',
    description:
      'Wait for a background process to complete and return its result. This call blocks your current turn until the process finishes. Use this when you need the result before continuing.',
    group: 'ai',
    persist: false,
    parametersSchema: {
      type: 'object',
      properties: {
        processId: { type: 'string', description: 'The process ID returned when the background process was started.' },
      },
      required: ['processId'],
    },
  },
};
