import { type CSSProperties, useEffect, useState } from 'react';
import { Card } from '@/client/lilka/components/molecules/Card';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useDebouncedAgentUpdate } from '@/client/lilka/hooks';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { SaveStatusLabel } from './SaveStatusLabel';

export interface PromptTabProps {
  agent: AgentResponse;
}

const rootStyle: CSSProperties = {
  padding: '16px clamp(16px, 3vw, 24px)',
  minWidth: 0,
  width: '100%',
  boxSizing: 'border-box',
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
};

const promptEditorCss = `
.lk-agent-prompt-card-wrap {
  flex: 1;
  min-height: calc(100vh - 148px);
  display: flex;
  flex-direction: column;
}

.lk-agent-prompt-card-wrap > div {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.lk-agent-prompt-card-wrap > div > div:last-child {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.lk-agent-prompt-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
}

.lk-agent-prompt-editor {
  flex: 1;
  width: 100%;
  min-height: calc(100vh - 260px);
  padding: 14px;
  background: var(--lk-bg-2);
  border: 1px solid var(--lk-border);
  border-radius: 8px;
  font-family: var(--lk-ff-mono);
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--lk-fg);
  outline: none;
  resize: vertical;
  overflow: auto;
  overflow-wrap: normal;
  tab-size: 2;
}

.lk-agent-prompt-editor:focus-visible {
  border-color: var(--lk-accent);
  box-shadow: 0 0 0 2px var(--lk-accent-ring);
}

.lk-agent-prompt-footer {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 11px;
  color: var(--lk-fg-3);
  font-family: var(--lk-ff-mono);
  min-width: 0;
}

.lk-agent-prompt-footer > span {
  min-width: 0;
  overflow-wrap: anywhere;
}

@media (max-width: 560px) {
  .lk-agent-prompt-editor {
    min-height: 280px;
    font-size: 12px;
  }

  .lk-agent-prompt-footer {
    flex-direction: column;
  }
}
`;

/**
 * PromptTab — system-prompt textarea wired to `agentRouter.updateAgent` via
 * `useDebouncedAgentUpdate`.
 */
export function PromptTab({ agent }: PromptTabProps) {
  const { updateField, status, error, lastSavedAt, flush } = useDebouncedAgentUpdate(agent.id);
  const [systemPrompt, setSystemPrompt] = useState(agent.systemPrompt ?? '');

  useEffect(() => {
    setSystemPrompt(agent.systemPrompt ?? '');
  }, [agent.systemPrompt]);

  const chars = systemPrompt.length;
  const approxTokens = Math.round(chars / 4);

  return (
    <div style={rootStyle}>
      <style>{promptEditorCss}</style>
      <div className="lk-agent-prompt-card-wrap">
        <Card
          title={uiText('components.system.prompt.8269be')}
          subtitle={uiText('console.base.instructions.that.guide.all.agent.behavior.db84b1')}
          pad={false}
        >
          <div className="lk-agent-prompt-body">
            <textarea
              aria-label={uiText('components.system.prompt.8269be')}
              className="lk-agent-prompt-editor"
              value={systemPrompt}
              onChange={(e) => {
                setSystemPrompt(e.target.value);
                updateField('systemPrompt', e.target.value);
              }}
              onBlur={flush}
              spellCheck={false}
              wrap="off"
            />
          {status === 'error' && error ? (
            <InlineStatus tone="error" compact>
              {error}
            </InlineStatus>
          ) : null}
          <div className="lk-agent-prompt-footer">
            <span>
              ~{approxTokens} tokens · {chars.toLocaleString(UI_LOCALE)} {uiText('components.characters.04ff0b')}
            </span>
            <SaveStatusLabel status={status} error={error} lastSavedAt={lastSavedAt} />
          </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
