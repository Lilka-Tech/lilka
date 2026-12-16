import { type ClipboardEvent, type FormEvent, memo, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './SecretRequestCard.module.css';
import { compactEnvTargetLabel, parseEnvPaste, type SecretRequestRenderMarker } from './secret-request.helpers';

export interface SecretRequestCardProps {
  marker: SecretRequestRenderMarker;
  projectId?: string | null;
  onContinue?: (text: string) => void;
}

/**
 * Inline chat card rendered when an agent invokes `request_secrets`.
 * Secret values travel directly from the form to `localSecretRouter.saveScopedSecrets`
 * (`.agents/.env` or `~/.agents/.env`, mode `0600`) and are never sent to the LLM.
 */
export const SecretRequestCard = memo(function SecretRequestCard({ marker, projectId, onContinue }: SecretRequestCardProps) {
  const effectiveProjectId = projectId ?? marker.projectId ?? undefined;
  const effectiveScope: 'project' | 'user' = marker.scope === 'project' && effectiveProjectId ? 'project' : 'user';
  const requestedKeys = useMemo(() => marker.items.map((item) => item.key), [marker.items]);

  const utils = trpc.useUtils?.();
  const statusQuery = trpc.localSecretRouter?.queryScopedSecretsStatus?.useQuery?.(
    {
      scope: effectiveScope,
      ...(effectiveScope === 'project' && effectiveProjectId ? { projectId: effectiveProjectId } : {}),
      names: requestedKeys,
    },
    { enabled: effectiveScope === 'user' || Boolean(effectiveProjectId) },
  );

  const saveMutation = trpc.localSecretRouter?.saveScopedSecrets?.useMutation?.({
    onSuccess: () => {
      void utils?.localSecretRouter?.queryScopedSecretsStatus?.invalidate?.();
      void utils?.localSecretRouter?.listUserProjectSecrets?.invalidate?.();
      void utils?.localSecretRouter?.getProjectEnvInfo?.invalidate?.();
    },
  });

  const [values, setValues] = useState<Record<string, string>>({});
  const [visibleKeys, setVisibleKeys] = useState<Record<string, boolean>>({});
  const [localSavedKeys, setLocalSavedKeys] = useState<string[]>([]);
  const [justSaved, setJustSaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteFeedback, setPasteFeedback] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const configuredSet = useMemo(() => {
    const base = statusQuery?.data?.configuredNames ?? marker.alreadyConfigured;
    return new Set([...base, ...localSavedKeys]);
  }, [statusQuery?.data?.configuredNames, marker.alreadyConfigured, localSavedKeys]);

  const targetPath = statusQuery?.data?.targetPath ?? marker.targetPath;
  const targetLabel = compactEnvTargetLabel(targetPath, effectiveScope);
  const configuredCount = marker.items.filter((item) => configuredSet.has(item.key)).length;
  const missingRequired = marker.items.filter((item) => item.required && !configuredSet.has(item.key));
  const allRequiredConfigured = missingRequired.length === 0;
  const showCollapsedSummary = allRequiredConfigured && !editing;

  const filledEntries = useMemo(
    () => marker.items.map((item) => ({ name: item.key, value: (values[item.key] ?? '').trim() })).filter((entry) => entry.value.length > 0),
    [marker.items, values],
  );

  const missingRequiredAfterDraft = useMemo(
    () => marker.items.filter((item) => item.required && !configuredSet.has(item.key) && !(values[item.key] ?? '').trim()),
    [marker.items, configuredSet, values],
  );

  const canSubmit = filledEntries.length > 0 && missingRequiredAfterDraft.length === 0 && !saveMutation?.isPending;

  const applyEnvPaste = (raw: string): number => {
    const parsed = parseEnvPaste(raw, requestedKeys);
    const matchedKeys = Object.keys(parsed);
    if (matchedKeys.length === 0) return 0;
    setValues((current) => ({ ...current, ...parsed }));
    setValidationError(null);
    setPasteFeedback(uiText('secretRequest.pasteApplied', { count: matchedKeys.length }));
    return matchedKeys.length;
  };

  const handleFieldPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData?.getData('text') ?? '';
    if (!pasted.includes('=')) return;
    if (!pasted.includes('\n') && requestedKeys.every((key) => !pasted.trim().startsWith(`${key}=`) && !pasted.trim().startsWith(`export ${key}=`))) {
      return;
    }
    const count = applyEnvPaste(pasted);
    if (count > 0) {
      event.preventDefault();
    }
  };

  const sendContinueMessage = (savedNames: string[]) => {
    if (!onContinue || savedNames.length === 0) return;
    onContinue(
      uiText('secretRequest.continueMessage', {
        keys: savedNames.join(', '),
        target: targetLabel,
      }),
    );
  };

  const handleSave = async (shouldContinue: boolean) => {
    setValidationError(null);
    setPasteFeedback(null);
    if (missingRequiredAfterDraft.length > 0) {
      setValidationError(
        uiText('secretRequest.missingRequired', {
          keys: missingRequiredAfterDraft.map((item) => item.key).join(', '),
        }),
      );
      return;
    }
    if (filledEntries.length === 0) {
      if (shouldContinue && allRequiredConfigured) {
        sendContinueMessage(marker.items.filter((item) => configuredSet.has(item.key)).map((item) => item.key));
      }
      return;
    }
    if (!saveMutation?.mutateAsync) {
      setValidationError(uiText('secretRequest.saveUnavailable'));
      return;
    }

    try {
      const response = await saveMutation.mutateAsync({
        scope: effectiveScope,
        ...(effectiveScope === 'project' && effectiveProjectId ? { projectId: effectiveProjectId } : {}),
        entries: filledEntries,
      });
      const saved = response?.savedNames ?? filledEntries.map((entry) => entry.name);
      setLocalSavedKeys((current) => [...new Set([...current, ...saved])]);
      setValues({});
      setVisibleKeys({});
      setPasteOpen(false);
      setPasteText('');
      setEditing(false);
      setJustSaved(true);
      if (shouldContinue) {
        sendContinueMessage(saved);
      }
    } catch (error) {
      setValidationError(error instanceof Error ? error.message : uiText('secretRequest.saveFailed'));
    }
  };

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    void handleSave(Boolean(onContinue));
  };

  const title = marker.title ?? uiText('secretRequest.defaultTitle');

  return (
    <section aria-label={title} className={styles.card} data-secret-request-card="true" data-complete={allRequiredConfigured ? 'true' : 'false'}>
      <div className={styles.header}>
        <div className={styles.headerLead}>
          <span className={styles.iconBadge} aria-hidden="true">
            <Icon name={allRequiredConfigured ? 'CircleCheck' : 'Lock'} size="sm" />
          </span>
          <div className={styles.headerText}>
            <div className={styles.eyebrowRow}>
              <span className={styles.eyebrow}>{uiText('secretRequest.eyebrow')}</span>
              <span className={styles.targetPill} title={targetPath}>
                {targetLabel}
              </span>
            </div>
            <h4 className={styles.title}>{title}</h4>
            {marker.reason ? <p className={styles.reason}>{marker.reason}</p> : null}
          </div>
        </div>

        <div className={styles.headerMeta}>
          <Chip tone={allRequiredConfigured ? 'ok' : 'accent'}>
            {allRequiredConfigured
              ? uiText('secretRequest.statusReady')
              : uiText('secretRequest.statusProgress', { configured: configuredCount, total: marker.items.length })}
          </Chip>
        </div>
      </div>

      <div className={styles.body}>
        {showCollapsedSummary ? (
          <div className={styles.summaryBar}>
            <div className={styles.configuredChips}>
              {marker.items.map((item) => {
                const isConfigured = configuredSet.has(item.key);
                return isConfigured ? (
                  <span key={item.key} className={styles.configuredChip}>
                    <Icon name="Check" size="sm" />
                    {item.key}
                  </span>
                ) : (
                  <Chip key={item.key} tone="default">
                    {item.key} · {uiText('secretRequest.optional')}
                  </Chip>
                );
              })}
            </div>
            <div className={styles.actions}>
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
                <Icon name="Pencil" size="sm" />
                {uiText('secretRequest.updateAction')}
              </Button>
              {justSaved && onContinue ? (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => sendContinueMessage(marker.items.filter((item) => configuredSet.has(item.key)).map((item) => item.key))}
                >
                  <Icon name="Send" size="sm" />
                  {uiText('secretRequest.continueAction')}
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <form onSubmit={handleFormSubmit} noValidate>
            {marker.items.length > 1 ? (
              <div className={styles.pasteToolbar}>
                <span className={styles.fieldDescription}>{uiText('secretRequest.multiHint')}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPasteOpen((open) => !open);
                    setPasteFeedback(null);
                  }}
                >
                  <Icon name="FileText" size="sm" />
                  {pasteOpen ? uiText('secretRequest.hidePasteEnv') : uiText('secretRequest.pasteEnv')}
                </Button>
              </div>
            ) : null}

            {pasteOpen ? (
              <div className={styles.pasteBox} style={{ marginTop: 8, marginBottom: 10 }}>
                <textarea
                  className={styles.pasteTextarea}
                  value={pasteText}
                  onChange={(event) => setPasteText(event.target.value)}
                  placeholder={marker.items.map((item) => `${item.key}=...`).join('\n')}
                  aria-label={uiText('secretRequest.pasteEnv')}
                  spellCheck={false}
                />
                <div className={styles.actions}>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    disabled={!pasteText.trim()}
                    onClick={() => {
                      const count = applyEnvPaste(pasteText);
                      if (count === 0) {
                        setPasteFeedback(uiText('secretRequest.pasteNoMatch'));
                      } else {
                        setPasteText('');
                        setPasteOpen(false);
                      }
                    }}
                  >
                    {uiText('secretRequest.applyPaste')}
                  </Button>
                </div>
              </div>
            ) : null}

            {pasteFeedback ? (
              <div style={{ marginBottom: 10 }}>
                <InlineStatus compact tone="info">
                  {pasteFeedback}
                </InlineStatus>
              </div>
            ) : null}

            <div className={styles.fieldsList} style={{ marginTop: marker.items.length > 1 ? 8 : 0 }}>
              {marker.items.map((item) => {
                const isConfigured = configuredSet.has(item.key);
                const draftValue = values[item.key] ?? '';
                const isVisible = Boolean(visibleKeys[item.key]);
                const inputId = `secret-request-${item.key}`;
                return (
                  <div key={item.key} className={styles.fieldCard} data-configured={isConfigured ? 'true' : 'false'}>
                    <div className={styles.fieldTop}>
                      <div className={styles.fieldIdentity}>
                        <label htmlFor={inputId} className={styles.keyCode}>
                          {item.key}
                        </label>
                        {item.label && item.label !== item.key ? <span className={styles.fieldLabel}>{item.label}</span> : null}
                      </div>
                      <div className={styles.fieldMeta}>
                        {isConfigured ? (
                          <Chip tone="ok">{uiText('secretRequest.configuredBadge')}</Chip>
                        ) : item.required ? (
                          <Chip tone="accent">{uiText('secretRequest.required')}</Chip>
                        ) : (
                          <Chip tone="default">{uiText('secretRequest.optional')}</Chip>
                        )}
                        {item.docsUrl ? (
                          <a href={item.docsUrl} target="_blank" rel="noopener noreferrer" className={styles.docsLink}>
                            <Icon name="Link" size="sm" />
                            {uiText('secretRequest.docsLink')}
                          </a>
                        ) : null}
                      </div>
                    </div>

                    {item.description ? <p className={styles.fieldDescription}>{item.description}</p> : null}

                    <div className={styles.inputShell}>
                      <input
                        id={inputId}
                        aria-label={item.key}
                        type={isVisible ? 'text' : 'password'}
                        className={styles.secretInput}
                        value={draftValue}
                        placeholder={isConfigured ? uiText('secretRequest.replacePlaceholder') : (item.placeholder ?? uiText('secretRequest.valuePlaceholder'))}
                        autoComplete="off"
                        spellCheck={false}
                        data-lpignore="true"
                        onPaste={handleFieldPaste}
                        onChange={(event) => {
                          setValues((current) => ({ ...current, [item.key]: event.target.value }));
                          setValidationError(null);
                        }}
                      />
                      {draftValue ? (
                        <button
                          type="button"
                          className={styles.inputIconButton}
                          aria-label={uiText('secretRequest.clearField')}
                          onClick={() => setValues((current) => ({ ...current, [item.key]: '' }))}
                        >
                          <Icon name="X" size="sm" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className={styles.inputIconButton}
                        aria-label={isVisible ? uiText('secrets.hide') : uiText('secrets.reveal')}
                        onClick={() => setVisibleKeys((current) => ({ ...current, [item.key]: !current[item.key] }))}
                      >
                        <Icon name={isVisible ? 'EyeOff' : 'Eye'} size="sm" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {validationError ? (
              <div style={{ marginTop: 10 }}>
                <InlineStatus compact tone="error">
                  {validationError}
                </InlineStatus>
              </div>
            ) : null}

            <div className={styles.footer} style={{ marginTop: 12 }}>
              <span className={styles.securityNote}>
                <Icon name="Lock" size="sm" />
                <span>{uiText('secretRequest.privacyNotice', { target: targetLabel })}</span>
              </span>

              <div className={styles.actions}>
                {editing && allRequiredConfigured ? (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
                    {uiText('common.cancel')}
                  </Button>
                ) : null}
                {onContinue ? (
                  <>
                    <Button type="button" variant="default" size="sm" disabled={!canSubmit} onClick={() => void handleSave(false)}>
                      <Icon name="Save" size="sm" />
                      {uiText('secretRequest.saveOnly')}
                    </Button>
                    <Button type="submit" variant="primary" size="sm" disabled={!canSubmit}>
                      <Icon name="Send" size="sm" />
                      {saveMutation?.isPending ? uiText('secretRequest.saving') : uiText('secretRequest.saveAndContinue')}
                    </Button>
                  </>
                ) : (
                  <Button type="submit" variant="primary" size="sm" disabled={!canSubmit}>
                    <Icon name="Save" size="sm" />
                    {saveMutation?.isPending ? uiText('secretRequest.saving') : uiText('secretRequest.saveOnly')}
                  </Button>
                )}
              </div>
            </div>
          </form>
        )}
      </div>
    </section>
  );
});
