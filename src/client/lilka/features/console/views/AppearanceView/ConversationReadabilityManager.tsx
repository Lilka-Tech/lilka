import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import {
  type ConversationReadability,
  DEFAULT_CONVERSATION_READABILITY,
  useConversationReadability,
} from '@/client/lilka/contexts/ConversationReadabilityContext';
import { t as uiText } from '@/client/lilka/i18n';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './ConversationReadabilityManager.module.css';

export function ConversationReadabilityManager() {
  const { preference, apply } = useConversationReadability();
  const [draft, setDraft] = useState(preference);
  const [feedback, setFeedback] = useState('');
  useEffect(() => setDraft(preference), [preference]);
  const changed = JSON.stringify(draft) !== JSON.stringify(preference);
  return (
    <Text as="div" tone="default" className={styles.root}>
      <p>{uiText('console.personal.reading.preferences.the.preview.applies.to.the.conversation.4aa6f0')}</p>
      <Inline wrap gap={16} align="stretch">
        <label className={styles.field}>
          {uiText('components.chat.text.size.3b5426')}
          <select
            className={`lk-select lk-control-compact ${styles.control}`}
            value={draft.fontSize}
            onChange={(event) => setDraft({ ...draft, fontSize: Number(event.target.value) as ConversationReadability['fontSize'] })}
            
          >
            <option value={13.5}>{uiText('console.default.13.5.px.c3bfb5')}</option>
            <option value={16}>{uiText('components.larger.16.px.8a67ec')}</option>
            <option value={18}>{uiText('components.large.18.px.270426')}</option>
          </select>
        </label>
        <label className={styles.field}>
          {uiText('console.message.and.activity.density.e752d9')}
          <select
            className={`lk-select lk-control-compact ${styles.control}`}
            value={draft.density}
            onChange={(event) => setDraft({ ...draft, density: event.target.value as ConversationReadability['density'] })}
            
          >
            <option value="comfortable">{uiText('appearance.comfortable.6dd2cd')}</option>
            <option value="compact">{uiText('components.compact.cd024e')}</option>
          </select>
        </label>
        <label className={styles.field}>
          {uiText('components.decorative.motion.3570d9')}
          <select
            className={`lk-select lk-control-compact ${styles.control}`}
            value={draft.motion}
            onChange={(event) => setDraft({ ...draft, motion: event.target.value as ConversationReadability['motion'] })}
            
          >
            <option value="system">{uiText('components.follow.system.50b45f')}</option>
            <option value="reduce">{uiText('components.reduce.motion.e3bcca')}</option>
            <option value="full">{uiText('components.full.motion.cb4727')}</option>
            <option value="off">{uiText('console.disable.decorative.effects.564011')}</option>
          </select>
        </label>
      </Inline>
      <Inline className="lk-form-actions" wrap gap={8} align="stretch">
        <Button
          type="button"
          variant="primary"
          className={styles.actionButton}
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
          className={styles.actionButton}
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
          className={styles.actionButton}
          disabled={!changed}
          onClick={() => {
            setDraft(preference);
            setFeedback(uiText('console.preview.discarded.3227e1'));
          }}
        >
          {uiText('console.discard.preview.ceb78f')}
        </Button>
      </Inline>
      {feedback && <p role="status">{feedback}</p>}
    </Text>
  );
}
