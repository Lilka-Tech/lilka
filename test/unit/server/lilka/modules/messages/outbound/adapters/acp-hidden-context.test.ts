import { expect, it } from 'bun:test';
import { AcpWorkspaceBridge } from '@/server/lilka/messages/outbound/adapters/acp-workspace-bridge';

for (const withContext of [false, true])
  it(`does not accept caller-owned execution IDs (task context=${withContext})`, async () => {
    const definition = {
      name: 'read_trigger_source',
      group: 'workspace',
      description: 'Read trusted task source',
      parametersSchema: { type: 'object', properties: {} },
    };
    let received: any;
    const dispatcher = {
      getSchema: () => definition,
      execute: async (_name: string, args: any) => {
        received = args;
        return {};
      },
    };
    const bridge = new (AcpWorkspaceBridge as any)(
      ['read_trigger_source'],
      dispatcher,
      { get: () => null },
      {},
      false,
      undefined,
      undefined,
      undefined,
      new Map(),
      withContext ? 'trusted-project' : undefined,
    );
    bridge.setExecutionContext({ taskId: withContext ? 'trusted-task' : undefined, conversationId: withContext ? 'trusted-conversation' : undefined });
    try {
      const config = await bridge.open();
      const env = Object.fromEntries(config.env.map((e: any) => [e.name, e.value]));
      const response = await fetch(env.LILKA_WORKSPACE_URL + '/execute', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.LILKA_WORKSPACE_TOKEN, 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'read_trigger_source',
          arguments: { __activeProjectId: 'forged-project', __activeTaskId: 'forged-trigger-task', __activeConversationId: 'forged-conversation' },
        }),
      });
      expect(response.status).toBe(200);
      expect(received.__activeTaskId).toBe(withContext ? 'trusted-task' : undefined);
      expect(received.__activeProjectId).toBe(withContext ? 'trusted-project' : undefined);
      expect(received.__activeConversationId).toBe(withContext ? 'trusted-conversation' : undefined);
      bridge.setExecutionContext({});
      await fetch(env.LILKA_WORKSPACE_URL + '/execute', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.LILKA_WORKSPACE_TOKEN, 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'read_trigger_source',
          arguments: { __activeTaskId: 'forged-next-task', __activeConversationId: 'forged-next-conversation' },
        }),
      });
      expect(received.__activeTaskId).toBeUndefined();
      expect(received.__activeConversationId).toBeUndefined();
    } finally {
      await bridge.close();
    }
  });
