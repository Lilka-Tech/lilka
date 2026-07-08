import type React from 'react';
import { AgentMsg } from '@/client/lilka/components/molecules/AgentMsg';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

export interface ExecutionContextTabProps {
  step: StepResponse;
}

export const ExecutionContextTab: React.FC<ExecutionContextTabProps> = ({ step }) => {
  const ctx = step.executionContext;
  if (!ctx) {
    return <EmptyState icon="File" title="Nenhum contexto de execução" description="Esta etapa não possui um contexto de execução salvo." />;
  }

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
          {ctx.systemPrompt || 'Nenhum System Prompt definido.'}
        </pre>
      </section>

      <section>
        <h3 style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginBottom: 8 }}>Mensagens</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {ctx.messages.map((msg, idx) => {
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
        <h3 style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginBottom: 8 }}>Ferramentas Disponíveis</h3>
        {ctx.tools.length === 0 ? (
          <p style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Nenhuma ferramenta disponível.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {ctx.tools.map((t) => (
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
          {JSON.stringify(ctx.modelConfig, null, 2)}
        </pre>
      </section>
    </div>
  );
};
