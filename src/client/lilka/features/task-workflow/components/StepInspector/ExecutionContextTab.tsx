import type React from 'react';
import { AgentMsg } from '@/client/lilka/components/molecules/AgentMsg';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

export interface ExecutionContextTabProps {
  step: StepResponse;
}

export const ExecutionContextTab: React.FC<ExecutionContextTabProps> = ({ step }) => {
  const ctx = step.executionContext;
  if (!ctx) {
    return (
      <EmptyState
        icon="File"
        title={uiText('task-workflow.no.execution.context.40869f')}
        description={uiText('task-workflow.this.step.has.no.saved.execution.context.cef2c1')}
      />
    );
  }

  const modelInput = (ctx.modelInput ?? {}) as {
    systemPrompt?: string;
    instructionContexts?: Array<{ source: string; content: string; private?: boolean }>;
    messages?: Array<{ role: string; content: string | unknown[] }>;
    tools?: Array<{ name: string; description: string; parameters: unknown }>;
    prompt?: Array<{ type: string; text: string }>;
  };
  const systemPrompt = modelInput.systemPrompt ?? ctx.systemPrompt ?? '';
  const messages = modelInput.messages ?? ctx.messages ?? [];
  const tools = modelInput.tools ?? ctx.tools ?? [];
  const instructions = modelInput.instructionContexts ?? [];
  const userMemory = instructions.find((item) => item.source === 'memory:user');
  const projectMemory = instructions.find((item) => item.source === 'memory:project');

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 24, overflowY: 'auto', flex: 1 }}>
      <section>
        <h3 style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginBottom: 8 }}>System Prompt</h3>
        <pre
          style={{
            padding: 12,
            borderRadius: 8,
            background: 'var(--lk-bg)',
            border: '1px solid var(--lk-border)',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            fontSize: 12,
            color: 'var(--lk-fg-2)',
            margin: 0,
            fontFamily: 'var(--lk-ff-mono)',
          }}
        >
          {systemPrompt || uiText('task-workflow.no.system.prompt.defined.76ad4f')}
        </pre>
      </section>

      {(instructions.length > 0 || userMemory || projectMemory) && (
        <section>
          <h3 style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginBottom: 8 }}>{uiText('task-workflow.structured.instructions.69a19a')}</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {instructions.map((instruction) => (
              <div
                key={instruction.source}
                style={{ padding: 12, borderRadius: 8, background: 'var(--lk-bg)', border: '1px solid var(--lk-border)' }}
                data-instruction-source={instruction.source}
              >
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg)', marginBottom: 6 }}>{instruction.source}</div>
                <pre style={{ fontSize: 11.5, color: 'var(--lk-fg-2)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0 }}>{instruction.content}</pre>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h3 style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginBottom: 8 }}>{uiText('projects.memories.51bd01')}</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8 }}>
          {[
            [uiText('task-workflow.user.memory.662db2'), userMemory],
            [uiText('memories.project.memory.98a4a4'), projectMemory],
          ].map(([label, memory]) => (
            <div key={label as string} style={{ padding: 12, borderRadius: 8, background: 'var(--lk-bg)', border: '1px solid var(--lk-border)' }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg)', marginBottom: 6 }}>{label as string}</div>
              <pre style={{ fontSize: 11.5, color: 'var(--lk-fg-2)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0 }}>
                {(memory as { content?: string } | undefined)?.content ?? uiText('task-workflow.not.included.in.this.execution.b9bb76')}
              </pre>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginBottom: 8 }}>{uiText('conversation-debugger.messages.d3b297')}</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {messages.map((msg, idx) => {
            if (msg.role === 'user') {
              // biome-ignore lint/suspicious/noArrayIndexKey: read-only inspector list rendered once in stable order
              return <UserMsg key={idx} text={typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content)} />;
            }
            return (
              <AgentMsg
                // biome-ignore lint/suspicious/noArrayIndexKey: read-only inspector list rendered once in stable order
                key={idx}
                agentName="Model"
                agentColor="var(--lk-accent)"
                agentAvatar="🤖"
                body={typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content)}
              />
            );
          })}
        </div>
      </section>

      <section>
        <h3 style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginBottom: 8 }}>{uiText('task-workflow.available.tools.681d9c')}</h3>
        {tools.length === 0 ? (
          <p style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('task-workflow.no.tools.available.f38934')}</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {tools.map((t) => (
              <div key={t.name} style={{ padding: 12, borderRadius: 8, background: 'var(--lk-bg)', border: '1px solid var(--lk-border)' }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg)', marginBottom: 4 }}>{t.name}</div>
                <div style={{ fontSize: 11.5, color: 'var(--lk-fg-2)', marginBottom: 8 }}>{t.description}</div>
                <pre
                  style={{ fontSize: 11, color: 'var(--lk-fg-3)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0, fontFamily: 'var(--lk-ff-mono)' }}
                >
                  {JSON.stringify(t.parameters, null, 2)}
                </pre>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h3 style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginBottom: 8 }}>Model Config</h3>
        <pre
          style={{
            padding: 12,
            borderRadius: 8,
            background: 'var(--lk-bg)',
            border: '1px solid var(--lk-border)',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            fontSize: 12,
            color: 'var(--lk-fg-2)',
            margin: 0,
            fontFamily: 'var(--lk-ff-mono)',
          }}
        >
          {JSON.stringify(ctx.requestMetadata ?? ctx.modelConfig ?? {}, null, 2)}
        </pre>
      </section>
    </div>
  );
};
