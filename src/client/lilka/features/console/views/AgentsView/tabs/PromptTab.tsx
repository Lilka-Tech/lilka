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

/* Default responses list */
.lk-default-responses {
  display: grid;
  gap: 10px;
}
.lk-default-response {
  display: grid;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--lk-border);
  border-radius: 10px;
  background: var(--lk-panel);
}
.lk-default-response__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.lk-default-response__badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--lk-accent);
}
.lk-default-response__remove {
  padding: 4px 10px;
  border: 1px solid var(--lk-border);
  border-radius: 6px;
  background: transparent;
  color: var(--lk-err, #ef4444);
  font: 600 12px var(--lk-ff);
  cursor: pointer;
}
.lk-default-response__remove:hover {
  border-color: var(--lk-err, #ef4444);
}
.lk-default-field {
  display: grid;
  gap: 4px;
}
.lk-default-field > span {
  font-size: 11px;
  font-weight: 600;
  color: var(--lk-fg-2);
}
.lk-default-field input,
.lk-default-field textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 36px;
  padding: 8px 10px;
  border: 1px solid var(--lk-border);
  border-radius: 8px;
  background: var(--lk-bg-2);
  color: var(--lk-fg);
  font: inherit;
  font-size: 12.5px;
}
.lk-default-field textarea {
  min-height: 66px;
  resize: vertical;
  line-height: 1.5;
}
.lk-default-field input:focus-visible,
.lk-default-field textarea:focus-visible {
  outline: none;
  border-color: var(--lk-accent);
  box-shadow: 0 0 0 2px var(--lk-accent-ring, color-mix(in oklab, var(--lk-accent) 22%, transparent));
}
.lk-default-response--new {
  border-style: dashed;
  background: var(--lk-bg-2);
}
.lk-default-response__add {
  justify-self: start;
  padding: 8px 14px;
  border: 1px solid var(--lk-accent);
  border-radius: 8px;
  background: var(--lk-accent-soft, color-mix(in oklab, var(--lk-accent) 12%, transparent));
  color: var(--lk-accent);
  font: 600 12.5px var(--lk-ff);
  cursor: pointer;
}
.lk-default-response__add:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.lk-default-responses__empty {
  margin: 0;
  padding: 14px;
  border: 1px dashed var(--lk-border);
  border-radius: 8px;
  color: var(--lk-fg-3);
  font-size: 12px;
  text-align: center;
}
`;

/**
 * PromptTab — system-prompt textarea wired to `agentRouter.updateAgent` via
 * `useDebouncedAgentUpdate`.
 */
export function PromptTab({ agent }: PromptTabProps) {
  const { updateField, status, error, lastSavedAt, flush } = useDebouncedAgentUpdate(agent.id);
  const [systemPrompt, setSystemPrompt] = useState(agent.systemPrompt ?? '');
  const [defaultResponses, setDefaultResponses] = useState(agent.defaultResponses ?? []);
  const [newLabel, setNewLabel] = useState('');
  const [newText, setNewText] = useState('');
  const choiceEngine = agent.model?.interactionKind === 'choice' || agent.fallbackModels?.some((model) => model.interactionKind === 'choice');

  useEffect(() => {
    setSystemPrompt(agent.systemPrompt ?? '');
  }, [agent.systemPrompt]);

  useEffect(() => {
    setDefaultResponses(agent.defaultResponses ?? []);
  }, [agent.defaultResponses]);

  const saveDefaults = (next: typeof defaultResponses) => {
    setDefaultResponses(next);
    if (next.every((response) => response.label.trim() && response.text.trim())) updateField('defaultResponses', next);
  };

  const chars = systemPrompt.length;
  const approxTokens = Math.round(chars / 4);

  return (
    <div style={rootStyle}>
      <style>{promptEditorCss}</style>
      <div className="lk-agent-prompt-card-wrap">
        <Card title={uiText('components.system.prompt.8269be')} subtitle={uiText('console.base.instructions.that.guide.all.agent.behavior.db84b1')} pad={false}>
          <div className="lk-agent-prompt-body">
            {choiceEngine ? (
              <p>
                {UI_LOCALE.startsWith('pt')
                  ? 'Para modelos System 1, estas instruções entram no state de cada escolha. O Agent continua usando as Tools permitidas e pode selecionar uma resposta padrão.'
                  : 'For System 1 models, these instructions enter the state of every choice. The Agent continues using permitted Tools and may select a default response.'}
              </p>
            ) : null}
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
        <DefaultResponsesCard
          responses={defaultResponses}
          newLabel={newLabel}
          newText={newText}
          setNewLabel={setNewLabel}
          setNewText={setNewText}
          saveDefaults={saveDefaults}
          flush={flush}
        />
      </div>
    </div>
  );
}

type DefaultResponse = NonNullable<AgentResponse['defaultResponses']>[number];
const defaultResponseText = UI_LOCALE.startsWith('pt')
  ? {
      title: 'Respostas padrão',
      subtitle: 'Opções que o modelo pode escolher para responder diretamente ao usuário — sem chamar uma Tool — ou para informar um bloqueio.',
      remove: 'Remover',
      newLabel: 'Novo rótulo',
      label: 'Rótulo',
      labelHint: 'ex.: saudação, bloqueio',
      newResponse: 'Nova resposta',
      response: 'Texto da resposta',
      responseHint: 'O texto exato enviado ao usuário quando esta resposta é escolhida.',
      add: 'Adicionar resposta',
      newTitle: 'Nova resposta padrão',
      empty: 'Nenhuma resposta padrão ainda. Adicione uma abaixo para o modelo poder respondê-la diretamente.',
    }
  : {
      title: 'Default responses',
      subtitle: 'Options the model can choose to answer the user directly — without calling a Tool — or to report a blocker.',
      remove: 'Remove',
      newLabel: 'New label',
      label: 'Label',
      labelHint: 'e.g. greeting, blocked',
      newResponse: 'New response',
      response: 'Response text',
      responseHint: 'The exact text sent to the user when this response is chosen.',
      add: 'Add response',
      newTitle: 'New default response',
      empty: 'No default responses yet. Add one below so the model can answer with it directly.',
    };

function DefaultResponsesCard({
  responses,
  newLabel,
  newText,
  setNewLabel,
  setNewText,
  saveDefaults,
  flush,
}: {
  responses: DefaultResponse[];
  newLabel: string;
  newText: string;
  setNewLabel: (value: string) => void;
  setNewText: (value: string) => void;
  saveDefaults: (responses: DefaultResponse[]) => void;
  flush: () => void;
}) {
  return (
    <Card title={defaultResponseText.title} subtitle={defaultResponseText.subtitle} pad={false}>
      <div className="lk-agent-prompt-body">
        <div className="lk-default-responses">
          {responses.length === 0 ? <p className="lk-default-responses__empty">{defaultResponseText.empty}</p> : null}
          {responses.map((response, index) => (
            <div key={response.id} className="lk-default-response">
              <div className="lk-default-response__head">
                <span className="lk-default-response__badge">
                  {defaultResponseText.title} {index + 1}
                </span>
                <button type="button" className="lk-default-response__remove" onClick={() => saveDefaults(responses.filter((item) => item.id !== response.id))}>
                  {defaultResponseText.remove}
                </button>
              </div>
              <label className="lk-default-field">
                <span>{defaultResponseText.label}</span>
                <input
                  aria-label={`Label ${response.id}`}
                  value={response.label}
                  maxLength={120}
                  placeholder={defaultResponseText.labelHint}
                  onChange={(event) => saveDefaults(responses.map((item) => (item.id === response.id ? { ...item, label: event.target.value } : item)))}
                  onBlur={flush}
                />
              </label>
              <label className="lk-default-field">
                <span>{defaultResponseText.response}</span>
                <textarea
                  aria-label={`Response ${response.id}`}
                  value={response.text}
                  maxLength={4000}
                  onChange={(event) => saveDefaults(responses.map((item) => (item.id === response.id ? { ...item, text: event.target.value } : item)))}
                  onBlur={flush}
                />
              </label>
            </div>
          ))}
        </div>

        <div className="lk-default-response lk-default-response--new">
          <span className="lk-default-response__badge">{defaultResponseText.newTitle}</span>
          <label className="lk-default-field">
            <span>{defaultResponseText.label}</span>
            <input
              aria-label={defaultResponseText.newLabel}
              placeholder={defaultResponseText.labelHint}
              value={newLabel}
              maxLength={120}
              onChange={(event) => setNewLabel(event.target.value)}
            />
          </label>
          <label className="lk-default-field">
            <span>{defaultResponseText.response}</span>
            <textarea
              aria-label={defaultResponseText.newResponse}
              placeholder={defaultResponseText.responseHint}
              value={newText}
              maxLength={4000}
              onChange={(event) => setNewText(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="lk-default-response__add"
            disabled={!newLabel.trim() || !newText.trim() || responses.length >= 16}
            onClick={() => {
              saveDefaults([...responses, { id: crypto.randomUUID(), label: newLabel.trim(), text: newText.trim() }]);
              setNewLabel('');
              setNewText('');
            }}
          >
            {defaultResponseText.add}
          </button>
        </div>
      </div>
    </Card>
  );
}
