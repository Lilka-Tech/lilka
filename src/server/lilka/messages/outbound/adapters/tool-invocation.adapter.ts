import { randomUUID } from 'node:crypto';
import Ajv from 'ajv';
import { ToolHookLifecycleService, type ToolLifecycleEvent } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';
import type { DomainToolSet } from '@/server/shared/types/message-generation.type';

type InvokeInput = {
  toolName: string;
  args: unknown;
  decisionSchema: unknown;
  resolveLiveTools: () => Promise<DomainToolSet>;
  confirmed?: boolean;
  signal?: AbortSignal;
  toolCallId?: string;
  emit: (event: ToolLifecycleEvent) => void | Promise<void>;
  /** Declaration-only Agent Tools execute through their child Agent bridge. */
  delegate?: () => Promise<unknown>;
};

/** Rechecks the live ToolSet before invoking its existing executor. */
export class SystemOneToolInvocationAdapter {
  private readonly lifecycle = new ToolHookLifecycleService();
  private readonly ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });

  async invoke(input: InvokeInput): Promise<unknown> {
    const toolCallId = input.toolCallId ?? randomUUID();
    let execute: DomainToolSet[string]['execute'];
    return this.lifecycle.execute({
      toolName: input.toolName,
      toolCallId,
      signal: input.signal,
      emit: input.emit,
      authorize: async () => {
        const liveTools = await input.resolveLiveTools();
        const tool = liveTools[input.toolName] as
          | (DomainToolSet[string] & { needsApproval?: boolean | ((args: unknown) => boolean | Promise<boolean>) })
          | undefined;
        if (!tool || (!tool.execute && !input.delegate)) throw new Error('TOOL_GRANT_REVOKED');
        const liveSchema = await this.schemaOf(tool.inputSchema);
        if (this.canonical(liveSchema) !== this.canonical(input.decisionSchema)) throw new Error('TOOL_SCHEMA_CHANGED');
        if (!this.ajv.validate(liveSchema as object, input.args)) throw new Error('TOOL_INPUT_INVALID');
        const approval = typeof tool.needsApproval === 'function' ? await tool.needsApproval(input.args) : tool.needsApproval;
        if (approval && !input.confirmed) throw new Error('TOOL_CONFIRMATION_REQUIRED');
        execute = tool.execute;
      },
      execute: async () => (input.delegate ? input.delegate() : execute?.(input.args, { abortSignal: input.signal, toolCallId })),
    });
  }

  private async schemaOf(schema: unknown): Promise<unknown> {
    if (schema && typeof schema === 'object' && 'jsonSchema' in schema) return (schema as { jsonSchema: unknown }).jsonSchema;
    return schema;
  }

  private canonical(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map((item) => this.canonical(item)).join(',')}]`;
    if (value && typeof value === 'object')
      return `{${Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => `${JSON.stringify(key)}:${this.canonical(item)}`)
        .join(',')}}`;
    return JSON.stringify(value);
  }
}
