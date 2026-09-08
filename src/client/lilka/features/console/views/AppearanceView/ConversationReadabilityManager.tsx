import { useEffect, useState } from 'react';
import { AgentMsgPartsList } from '@/client/lilka/components/molecules/AgentMsg';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import {
  type ConversationReadability,
  ConversationReadabilityPreview,
  conversationReadabilityStyle,
  DEFAULT_CONVERSATION_READABILITY,
  useConversationReadability,
  useReducedDecorativeMotion,
} from '@/client/lilka/contexts/ConversationReadabilityContext';
import { BackgroundCanvas } from '@/client/lilka/features/appearance/backgrounds/BackgroundCanvas';

function ReadingPreview() {
  const { preference } = useConversationReadability();
  const reduced = useReducedDecorativeMotion();
  return (
    <section
      aria-label="Prévia de leitura da conversa"
      onClickCapture={(event) => {
        if ((event.target as HTMLElement).closest('a')) event.preventDefault();
      }}
      style={{
        ...conversationReadabilityStyle(preference),
        position: 'relative',
        overflow: 'hidden',
        border: '1px solid var(--lk-border)',
        borderRadius: 10,
        padding: 16,
        minWidth: 0,
      }}
    >
      <BackgroundCanvas
        definition={{
          manifestVersion: '1.0',
          kind: 'ambient',
          renderer: 'css',
          effect: 'gradient-flow',
          colors: ['var(--lk-accent)', 'var(--lk-bg)'],
          opacity: 0.3,
          scale: 24,
          intensity: 0.5,
          speed: 1,
          reactive: false,
        }}
      />
      <div style={{ position: 'relative', display: 'grid', gap: 'var(--lk-chat-message-gap)', minWidth: 0, color: 'var(--lk-fg)' }}>
        <span role="status">
          {preference.motion === 'off'
            ? 'Efeitos decorativos desativados na prévia.'
            : reduced
              ? 'Movimento reduzido na prévia.'
              : 'Movimento completo na prévia.'}
        </span>
        <UserMsg text="Como ficou o resultado?" />
        <AgentMsgPartsList
          compact={false}
          parts={[
            {
              type: 'text',
              text: 'A resposta continua legível com **destaques**, listas, `código` e [um link de exemplo](https://example.invalid/preview). As ações permanecem disponíveis.',
            },
            {
              type: 'tool-call',
              toolCall: {
                id: 'readability-preview',
                name: 'file_read',
                input: '{"path":"exemplo.txt"}',
                out: 'Conteúdo de exemplo; nenhuma ferramenta foi executada.',
                status: 'done',
              },
            },
          ]}
        />
        <div
          role="alert"
          style={{
            border: '1px solid var(--lk-err)',
            color: 'var(--lk-err)',
            background: 'var(--lk-panel)',
            padding: 10,
            borderRadius: 8,
            overflowWrap: 'anywhere',
          }}
        >
          <strong>Erro de exemplo:</strong> não foi possível abrir o arquivo. Confira o caminho e tente novamente.
        </div>
      </div>
    </section>
  );
}

export function ConversationReadabilityManager() {
  const { preference, apply } = useConversationReadability();
  const [draft, setDraft] = useState(preference);
  const [feedback, setFeedback] = useState('');
  useEffect(() => setDraft(preference), [preference]);
  const changed = JSON.stringify(draft) !== JSON.stringify(preference);
  return (
    <div style={{ display: 'grid', gap: 16, minWidth: 0, color: 'var(--lk-fg)' }}>
      <p>Preferências pessoais de leitura. A prévia só é aplicada à conversa quando você confirmar abaixo.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        <label style={{ display: 'grid', gap: 6, minWidth: 0 }}>
          Tamanho do texto do chat
          <select
            className="lk-select"
            value={draft.fontSize}
            onChange={(event) => setDraft({ ...draft, fontSize: Number(event.target.value) as ConversationReadability['fontSize'] })}
            style={{ minHeight: 44, maxWidth: '100%' }}
          >
            <option value={13.5}>Padrão (13,5 px)</option>
            <option value={16}>Maior (16 px)</option>
            <option value={18}>Grande (18 px)</option>
          </select>
        </label>
        <label style={{ display: 'grid', gap: 6, minWidth: 0 }}>
          Densidade de mensagens e atividade
          <select
            className="lk-select"
            value={draft.density}
            onChange={(event) => setDraft({ ...draft, density: event.target.value as ConversationReadability['density'] })}
            style={{ minHeight: 44, maxWidth: '100%' }}
          >
            <option value="comfortable">Confortável</option>
            <option value="compact">Compacta</option>
          </select>
        </label>
        <label style={{ display: 'grid', gap: 6, minWidth: 0 }}>
          Movimento decorativo
          <select
            className="lk-select"
            value={draft.motion}
            onChange={(event) => setDraft({ ...draft, motion: event.target.value as ConversationReadability['motion'] })}
            style={{ minHeight: 44, maxWidth: '100%' }}
          >
            <option value="system">Seguir o sistema</option>
            <option value="reduce">Reduzir movimento</option>
            <option value="full">Movimento completo</option>
            <option value="off">Desativar efeitos decorativos</option>
          </select>
        </label>
      </div>
      <ConversationReadabilityPreview preference={draft}>
        <ReadingPreview />
      </ConversationReadabilityPreview>
      <div className="lk-form-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button
          type="button"
          className="lk-btn lk-primary"
          style={{ minHeight: 44 }}
          disabled={!changed}
          onClick={() => {
            apply(draft);
            setFeedback('Preferências pessoais aplicadas.');
          }}
        >
          Aplicar preferências
        </button>
        <button
          type="button"
          className="lk-btn lk-ghost"
          style={{ minHeight: 44 }}
          onClick={() => {
            setDraft(DEFAULT_CONVERSATION_READABILITY);
            setFeedback('Padrão restaurado na prévia. Aplique para salvar.');
          }}
        >
          Restaurar padrão na prévia
        </button>
        <button
          type="button"
          className="lk-btn lk-ghost"
          style={{ minHeight: 44 }}
          disabled={!changed}
          onClick={() => {
            setDraft(preference);
            setFeedback('Prévia descartada.');
          }}
        >
          Descartar prévia
        </button>
      </div>
      {feedback && <p role="status">{feedback}</p>}
    </div>
  );
}
