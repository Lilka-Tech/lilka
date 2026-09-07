import { describe, expect, it } from 'bun:test';
import { UpdateAgentSchema } from '@/server/lilka/agents/inbound/dtos/agent.dto';

const agentId = '00000000-0000-4000-8000-000000000401';
const modelId = '00000000-0000-4000-8000-000000000402';
const fallbackModelId = '00000000-0000-4000-8000-000000000404';
const toolId = '00000000-0000-4000-8000-000000000403';

describe('Agent DTOs', () => {
  it('does not reset omitted agent settings during an association-only update', () => {
    const input = { id: agentId, toolCallPermissions: [{ kind: 'tool', toolId }] };
    expect(UpdateAgentSchema.parse(input)).toEqual(input);
  });

  it('accepts modelId and toolCallPermissions when updating an agent', () => {
    const result = UpdateAgentSchema.safeParse({
      id: agentId,
      modelId,
      fallbackModelIds: [fallbackModelId],
      toolCallPermissions: [{ kind: 'tool', toolId }],
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.fallbackModelIds).toEqual([fallbackModelId]);
  });

  it('strips the TypeORM model relation on update input', () => {
    const result = UpdateAgentSchema.safeParse({
      id: agentId,
      model: { id: modelId },
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect('model' in result.data).toBe(false);
  });
});
