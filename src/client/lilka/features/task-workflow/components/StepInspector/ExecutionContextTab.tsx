import type React from 'react';
import { AgentMsg } from '@/client/lilka/components/molecules/AgentMsg';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './ExecutionContextTab.module.css';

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
    <Stack gap={24} padding={16} className={styles.root}>
      <section>
        <h3 className={styles.sectionTitle}>System Prompt</h3>
        <pre className={styles.codeBlock}>
          {systemPrompt || uiText('task-workflow.no.system.prompt.defined.76ad4f')}
        </pre>
      </section>

      {(instructions.length > 0 || userMemory || projectMemory) && (
        <section>
          <h3 className={styles.sectionTitle}>{uiText('task-workflow.structured.instructions.69a19a')}</h3>
          <Stack gap={8}>
            {instructions.map((instruction) => (
              <div
                key={instruction.source}
                className={styles.card}
                data-instruction-source={instruction.source}
              >
                <Text as="div" size={12} weight={600} tone="default" className={styles.cardTitle}>{instruction.source}</Text>
                <pre className={styles.cardPre}>{instruction.content}</pre>
              </div>
            ))}
          </Stack>
        </section>
      )}

      <section>
        <h3 className={styles.sectionTitle}>{uiText('projects.memories.51bd01')}</h3>
        <div className={styles.memoryGrid}>
          {[
            [uiText('task-workflow.user.memory.662db2'), userMemory],
            [uiText('memories.project.memory.98a4a4'), projectMemory],
          ].map(([label, memory]) => (
            <div key={label as string} className={styles.card}>
              <Text as="div" size={12} weight={600} tone="default" className={styles.cardTitle}>{label as string}</Text>
              <pre className={styles.cardPre}>
                {(memory as { content?: string } | undefined)?.content ?? uiText('task-workflow.not.included.in.this.execution.b9bb76')}
              </pre>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 className={styles.sectionTitle}>{uiText('conversation-debugger.messages.d3b297')}</h3>
        <Stack gap={12}>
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
        </Stack>
      </section>

      <section>
        <h3 className={styles.sectionTitle}>{uiText('task-workflow.available.tools.681d9c')}</h3>
        {tools.length === 0 ? (
          <Text as="p" size={12} tone="muted">{uiText('task-workflow.no.tools.available.f38934')}</Text>
        ) : (
          <Stack gap={8}>
            {tools.map((t) => (
              <div key={t.name} className={styles.card}>
                <Text as="div" size={12} weight={600} tone="default" className={styles.toolName}>{t.name}</Text>
                <div className={styles.toolDescription}>{t.description}</div>
                <pre className={styles.toolParameters}>
                  {JSON.stringify(t.parameters, null, 2)}
                </pre>
              </div>
            ))}
          </Stack>
        )}
      </section>

      <section>
        <h3 className={styles.sectionTitle}>Model Config</h3>
        <pre className={styles.codeBlock}>
          {JSON.stringify(ctx.requestMetadata ?? ctx.modelConfig ?? {}, null, 2)}
        </pre>
      </section>
    </Stack>
  );
};
