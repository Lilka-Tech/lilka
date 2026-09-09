import { type CSSProperties, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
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
  padding: '20px clamp(16px, 4vw, 28px)',
  minWidth: 0,
  maxWidth: 820,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

const promptEditorCss = `
.lk-agent-prompt-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.lk-agent-prompt-editor {
  width: 100%;
  min-height: 360px;
  max-height: min(68vh, 760px);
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
    min-height: 300px;
    font-size: 12px;
  }

  .lk-agent-prompt-footer {
    flex-direction: column;
  }
}
`;

/**
 * PromptTab — system-prompt textarea wired to `agentRouter.updateAgent` via
 * `useDebouncedAgentUpdate`. "Sugerir" and "Versões" buttons are rendered
 * disabled with explanatory tooltips; they will light up once the suggest
 * endpoint and agent-version history land as separate epics.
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
      <Card
        title={uiText('components.system.prompt.8269be')}
        subtitle={uiText('console.base.instructions.that.guide.all.agent.behavior.db84b1')}
        pad={false}
        right={
          <div className="lk-agent-prompt-actions">
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="Sparkles" size="sm" />}
              disabled
              title={uiText('console.automatic.suggestions.are.not.yet.available.for.this.agent.db7554')}
            >
              {uiText('components.suggest.prompt.4aa879')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="Git" size="sm" />}
              disabled
              title={uiText('console.version.history.is.not.yet.available.for.prompts.ad49a7')}
            >
              {uiText('console.view.versions.279493')}
            </Button>
          </div>
        }
      >
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <InlineStatus compact role="note" icon="Flag" style={{ color: 'var(--lk-fg-2)' }}>
            {uiText('console.suggestions.and.history.are.not.available.yet.edit.the.aafaa5')}
          </InlineStatus>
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
  );
}
