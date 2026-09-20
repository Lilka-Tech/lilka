import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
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
import { t as uiText } from '@/client/lilka/i18n';

function ReadingPreview() {
  const { preference } = useConversationReadability();
  const reduced = useReducedDecorativeMotion();
  return (
    <section
      aria-label={uiText('console.conversation.readability.preview.f6b758')}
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
            ? uiText('console.decorative.effects.disabled.in.the.preview.a2f697')
            : reduced
              ? uiText('console.reduced.motion.in.the.preview.1b6df7')
              : uiText('console.full.motion.in.the.preview.7c4cba')}
        </span>
        <UserMsg text={uiText('components.how.does.the.result.look.5cbc20')} />
        <AgentMsgPartsList
          compact={false}
          parts={[
            {
              type: 'text',
              text: uiText('console.the.response.remains.readable.with.emphasis.lists.code.and.dd34ff'),
            },
            {
              type: 'tool-call',
              toolCall: {
                id: 'readability-preview',
                name: 'file_read',
                input: '{"path":"exemplo.txt"}',
                out: uiText('console.sample.content.no.tool.was.executed.18f9ae'),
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
          <strong>{uiText('console.example.error.888fd9')}</strong> {uiText('console.could.not.open.the.file.check.the.path.and.8a4012')}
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
      <p>{uiText('console.personal.reading.preferences.the.preview.applies.to.the.conversation.4aa6f0')}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        <label style={{ display: 'grid', gap: 6, minWidth: 0 }}>
          {uiText('components.chat.text.size.3b5426')}
          <select
            className="lk-select lk-control-compact"
            value={draft.fontSize}
            onChange={(event) => setDraft({ ...draft, fontSize: Number(event.target.value) as ConversationReadability['fontSize'] })}
            style={{ maxWidth: '100%' }}
          >
            <option value={13.5}>{uiText('console.default.13.5.px.c3bfb5')}</option>
            <option value={16}>{uiText('components.larger.16.px.8a67ec')}</option>
            <option value={18}>{uiText('components.large.18.px.270426')}</option>
          </select>
        </label>
        <label style={{ display: 'grid', gap: 6, minWidth: 0 }}>
          {uiText('console.message.and.activity.density.e752d9')}
          <select
            className="lk-select lk-control-compact"
            value={draft.density}
            onChange={(event) => setDraft({ ...draft, density: event.target.value as ConversationReadability['density'] })}
            style={{ maxWidth: '100%' }}
          >
            <option value="comfortable">{uiText('appearance.comfortable.6dd2cd')}</option>
            <option value="compact">{uiText('components.compact.cd024e')}</option>
          </select>
        </label>
        <label style={{ display: 'grid', gap: 6, minWidth: 0 }}>
          {uiText('components.decorative.motion.3570d9')}
          <select
            className="lk-select lk-control-compact"
            value={draft.motion}
            onChange={(event) => setDraft({ ...draft, motion: event.target.value as ConversationReadability['motion'] })}
            style={{ maxWidth: '100%' }}
          >
            <option value="system">{uiText('components.follow.system.50b45f')}</option>
            <option value="reduce">{uiText('components.reduce.motion.e3bcca')}</option>
            <option value="full">{uiText('components.full.motion.cb4727')}</option>
            <option value="off">{uiText('console.disable.decorative.effects.564011')}</option>
          </select>
        </label>
      </div>
      <ConversationReadabilityPreview preference={draft}>
        <ReadingPreview />
      </ConversationReadabilityPreview>
      <div className="lk-form-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Button
          type="button"
          variant="primary"
          style={{ minHeight: 44 }}
          disabled={!changed}
          onClick={() => {
            apply(draft);
            setFeedback(uiText('console.personal.preferences.applied.4594fa'));
          }}
        >
          {uiText('console.apply.preferences.5a1fe3')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          style={{ minHeight: 44 }}
          onClick={() => {
            setDraft(DEFAULT_CONVERSATION_READABILITY);
            setFeedback(uiText('console.defaults.restored.in.the.preview.apply.to.save.8300d7'));
          }}
        >
          {uiText('console.restore.defaults.in.preview.798024')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          style={{ minHeight: 44 }}
          disabled={!changed}
          onClick={() => {
            setDraft(preference);
            setFeedback(uiText('console.preview.discarded.3227e1'));
          }}
        >
          {uiText('console.discard.preview.ceb78f')}
        </Button>
      </div>
      {feedback && <p role="status">{feedback}</p>}
    </div>
  );
}
