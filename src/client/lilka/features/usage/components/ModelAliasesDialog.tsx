import { type FormEvent, type RefObject, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Field } from '@/client/lilka/components/molecules/Field';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { formatCompactTokens, formatInteger, formatUsd, sourceDisplayName } from '../usageFormatters';
import styles from './UsageModals.module.css';

export interface ModelAliasesDialogProps {
  open: boolean;
  onClose: () => void;
  prefillPattern?: string | null;
  onSaved?: () => void;
}

interface UnpricedModelRow {
  source: string;
  rawModel: string;
  requests: number;
  totalTokens: number;
}

interface AliasRow {
  pattern: string;
  targetModelId: string;
  note: string | null;
  isDefault: boolean;
  updatedAtMs: number;
}

interface PaidModelOption {
  modelId: string;
  name: string;
  promptPerMillion: number;
  completionPerMillion: number;
}

const GENERIC_RAW_MODEL_NAMES = new Set(['auto', 'unknown', 'default', 'main']);

function buildAliasPattern(rawModel: string, source?: string | null): string {
  const trimmed = rawModel.trim();
  const trimmedSource = source?.trim();
  if (trimmedSource && GENERIC_RAW_MODEL_NAMES.has(trimmed.toLowerCase())) {
    return `${trimmedSource}:${trimmed}`;
  }
  return trimmed;
}

function findMatchingAlias(aliases: readonly AliasRow[], pattern: string | null | undefined): AliasRow | null {
  const normalized = pattern?.trim().toLowerCase();
  if (!normalized) return null;
  return aliases.find((item) => item.pattern.toLowerCase() === normalized) ?? null;
}

function formatAliasError(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return uiText('usage.aliases.actionFailed');
}

function formatRatePair(model: PaidModelOption): string {
  return uiText('usage.aliases.ratePair', {
    prompt: formatUsd(model.promptPerMillion),
    completion: formatUsd(model.completionPerMillion),
  });
}

function UnpricedModelsSection({ models, onSelectModel }: { models: readonly UnpricedModelRow[]; onSelectModel: (model: UnpricedModelRow) => void }) {
  if (models.length === 0) return null;

  return (
    <div className={styles.formSection}>
      <div className={styles.dividerRow}>
        <span className={styles.formSectionTitle}>{uiText('usage.aliases.unpricedTitle')}</span>
        <Chip tone="run">{uiText('usage.aliases.unpricedCount', { count: models.length })}</Chip>
      </div>
      <div className={styles.tableScroll}>
        <table className={styles.table}>
          <thead>
            <tr className={styles.headRow}>
              <th className={styles.headCellLeft}>{uiText('usage.aliases.colSource')}</th>
              <th className={styles.headCellLeft}>{uiText('usage.aliases.colRawModel')}</th>
              <th className={styles.headCell}>{uiText('usage.aliases.colRequests')}</th>
              <th className={styles.headCell}>{uiText('usage.aliases.colTokens')}</th>
              <th className={styles.headCell}>{uiText('usage.aliases.colAction')}</th>
            </tr>
          </thead>
          <tbody>
            {models.map((item) => (
              <tr key={`${item.source}:${item.rawModel}`}>
                <td className={styles.cellLeft}>{sourceDisplayName(item.source)}</td>
                <td className={styles.cellLeft}>
                  <span className={styles.monoCode}>{item.rawModel}</span>
                </td>
                <td className={styles.cell}>{formatInteger(item.requests)}</td>
                <td className={styles.cell}>{formatCompactTokens(item.totalTokens)}</td>
                <td className={styles.cell}>
                  <Button size="sm" variant="default" onClick={() => onSelectModel(item)}>
                    {uiText('usage.aliases.use')}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AliasesListSection({
  aliases,
  paidModelMap,
  deletingPattern,
  onEdit,
  onDelete,
}: {
  aliases: readonly AliasRow[];
  paidModelMap: ReadonlyMap<string, PaidModelOption>;
  deletingPattern: string | null;
  onEdit: (alias: AliasRow) => void;
  onDelete: (pattern: string) => void;
}) {
  return (
    <div className={styles.formSection}>
      <div className={styles.dividerRow}>
        <span className={styles.formSectionTitle}>{uiText('usage.aliases.listTitle')}</span>
        <Text as="span" size={11} tone="muted">
          {uiText('usage.aliases.listCount', { count: aliases.length })}
        </Text>
      </div>
      {aliases.length === 0 ? (
        <EmptyState icon="Model" title={uiText('usage.aliases.emptyTitle')} description={uiText('usage.aliases.emptyDescription')} density="inline" />
      ) : (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr className={styles.headRow}>
                <th className={styles.headCellLeft}>{uiText('usage.aliases.colPattern')}</th>
                <th className={styles.headCellLeft}>{uiText('usage.aliases.colTarget')}</th>
                <th className={styles.headCellLeft}>{uiText('usage.aliases.colNote')}</th>
                <th className={styles.headCell}>{uiText('usage.aliases.colAction')}</th>
              </tr>
            </thead>
            <tbody>
              {aliases.map((alias) => {
                const matchedPaid = paidModelMap.get(alias.targetModelId);
                return (
                  <tr key={alias.pattern}>
                    <td className={styles.cellLeft}>
                      <Stack gap={4}>
                        <span className={styles.monoCode}>{alias.pattern}</span>
                        <div>
                          <Chip tone={alias.isDefault ? 'default' : 'info'}>
                            {alias.isDefault ? uiText('usage.aliases.badgeDefault') : uiText('usage.aliases.badgeCustom')}
                          </Chip>
                        </div>
                      </Stack>
                    </td>
                    <td className={styles.cellLeft}>
                      <Stack gap={2}>
                        <span className={styles.monoCode}>{alias.targetModelId}</span>
                        {matchedPaid ? <span className={styles.rateHint}>{formatRatePair(matchedPaid)}</span> : null}
                      </Stack>
                    </td>
                    <td className={styles.cellLeft}>
                      <Text as="span" size={11} tone="muted">
                        {alias.note || '—'}
                      </Text>
                    </td>
                    <td className={styles.cell}>
                      <Inline gap={4} justify="end">
                        <Button size="sm" variant="ghost" onClick={() => onEdit(alias)}>
                          {uiText('usage.aliases.edit')}
                        </Button>
                        {!alias.isDefault ? (
                          <Button size="sm" variant="ghost" disabled={deletingPattern === alias.pattern} onClick={() => onDelete(alias.pattern)}>
                            {uiText('usage.aliases.removeOrRestore')}
                          </Button>
                        ) : null}
                      </Inline>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AliasFormNotices({ errorMessage, feedback }: { errorMessage: string | null; feedback: string | null }) {
  return (
    <>
      {errorMessage ? (
        <InlineStatus tone="error" compact>
          {errorMessage}
        </InlineStatus>
      ) : null}
      {feedback ? (
        <InlineStatus tone="success" compact>
          {feedback}
        </InlineStatus>
      ) : null}
    </>
  );
}

function AliasFormActions({
  hasAnyInput,
  isMutating,
  isSaving,
  onClear,
}: {
  hasAnyInput: boolean;
  isMutating: boolean;
  isSaving: boolean;
  onClear: () => void;
}) {
  return (
    <Inline gap={8} justify="end">
      {hasAnyInput ? (
        <Button size="sm" variant="ghost" disabled={isMutating} onClick={onClear}>
          {uiText('usage.aliases.clear')}
        </Button>
      ) : null}
      <Button type="submit" size="sm" variant="accent" disabled={isMutating}>
        {isSaving ? uiText('usage.aliases.saving') : uiText('usage.aliases.save')}
      </Button>
    </Inline>
  );
}

function AliasFormSection({
  idPrefix,
  targetInputRef,
  pattern,
  targetModelId,
  note,
  errorMessage,
  feedback,
  paidModels,
  selectedPaidModel,
  isMutating,
  isSaving,
  onPatternChange,
  onTargetChange,
  onNoteChange,
  onClear,
  onSubmit,
}: {
  idPrefix: string;
  targetInputRef: RefObject<HTMLInputElement | null>;
  pattern: string;
  targetModelId: string;
  note: string;
  errorMessage: string | null;
  feedback: string | null;
  paidModels: readonly PaidModelOption[];
  selectedPaidModel: PaidModelOption | null;
  isMutating: boolean;
  isSaving: boolean;
  onPatternChange: (value: string) => void;
  onTargetChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onClear: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const datalistId = `${idPrefix}-paid-models`;
  const hasAnyInput = Boolean(pattern || targetModelId || note);
  const targetHint = selectedPaidModel ? `${selectedPaidModel.name} · ${formatRatePair(selectedPaidModel)}` : uiText('usage.aliases.targetHint');

  return (
    <form className={styles.aliasFormCard} onSubmit={onSubmit}>
      <div className={styles.formSectionTitle}>{uiText('usage.aliases.formTitle')}</div>
      <AliasFormNotices errorMessage={errorMessage} feedback={feedback} />

      <div className={styles.formGrid}>
        <Field label={uiText('usage.aliases.patternLabel')} htmlFor={`${idPrefix}-pattern`}>
          <input
            id={`${idPrefix}-pattern`}
            type="text"
            maxLength={200}
            placeholder="kiro:auto"
            className={INPUT_CLASS}
            value={pattern}
            onChange={(event) => onPatternChange(event.target.value)}
          />
        </Field>

        <Field label={uiText('usage.aliases.targetLabel')} htmlFor={`${idPrefix}-target`} hint={targetHint}>
          <input
            ref={targetInputRef}
            id={`${idPrefix}-target`}
            type="text"
            list={datalistId}
            maxLength={200}
            placeholder="anthropic/claude-sonnet-4"
            className={INPUT_CLASS}
            value={targetModelId}
            onChange={(event) => onTargetChange(event.target.value)}
          />
          <datalist id={datalistId}>
            {paidModels.map((model) => (
              <option key={model.modelId} value={model.modelId}>
                {`${model.name} (${formatRatePair(model)})`}
              </option>
            ))}
          </datalist>
        </Field>
      </div>

      <Field label={uiText('usage.aliases.noteLabel')} htmlFor={`${idPrefix}-note`}>
        <input
          id={`${idPrefix}-note`}
          type="text"
          maxLength={400}
          placeholder={uiText('usage.aliases.notePlaceholder')}
          className={INPUT_CLASS}
          value={note}
          onChange={(event) => onNoteChange(event.target.value)}
        />
      </Field>

      <AliasFormActions hasAnyInput={hasAnyInput} isMutating={isMutating} isSaving={isSaving} onClear={onClear} />
    </form>
  );
}

function resolveAliasPrefillFields(key: string, matched: AliasRow | null) {
  if (!matched) {
    return { pattern: key, targetModelId: '', note: '', hasMatch: false };
  }
  return { pattern: matched.pattern, targetModelId: matched.targetModelId, note: matched.note ?? '', hasMatch: true };
}

function useAliasFormState(open: boolean, prefillPattern: string | null | undefined, aliases: readonly AliasRow[]) {
  const [pattern, setPattern] = useState(prefillPattern ?? '');
  const [targetModelId, setTargetModelId] = useState('');
  const [note, setNote] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const dirtyRef = useRef(false);
  const appliedKeyRef = useRef<string | null>(null);
  const hydratedMatchRef = useRef(false);

  useEffect(() => {
    if (!open) {
      appliedKeyRef.current = null;
      dirtyRef.current = false;
      hydratedMatchRef.current = false;
      return;
    }

    const key = prefillPattern ?? '';
    const matched = findMatchingAlias(aliases, prefillPattern);

    if (appliedKeyRef.current !== key) {
      const next = resolveAliasPrefillFields(key, matched);
      appliedKeyRef.current = key;
      dirtyRef.current = false;
      hydratedMatchRef.current = next.hasMatch;
      setPattern(next.pattern);
      setTargetModelId(next.targetModelId);
      setNote(next.note);
      setFeedback(null);
      setErrorMessage(null);
      return;
    }

    if (!dirtyRef.current && !hydratedMatchRef.current && matched) {
      hydratedMatchRef.current = true;
      setPattern(matched.pattern);
      setTargetModelId(matched.targetModelId);
      setNote(matched.note ?? '');
    }
  }, [open, prefillPattern, aliases]);

  const setUserPattern = (value: string) => {
    dirtyRef.current = true;
    setPattern(value);
  };

  const setUserTarget = (value: string) => {
    dirtyRef.current = true;
    setTargetModelId(value);
  };

  const setUserNote = (value: string) => {
    dirtyRef.current = true;
    setNote(value);
  };

  const applyEditAlias = (alias: AliasRow) => {
    dirtyRef.current = true;
    setPattern(alias.pattern);
    setTargetModelId(alias.targetModelId);
    setNote(alias.note ?? '');
    setErrorMessage(null);
    setFeedback(null);
  };

  const applyUnpricedModel = (item: UnpricedModelRow) => {
    const nextPattern = buildAliasPattern(item.rawModel, item.source);
    const matched = findMatchingAlias(aliases, nextPattern);
    dirtyRef.current = true;
    setPattern(matched ? matched.pattern : nextPattern);
    if (matched) {
      setTargetModelId(matched.targetModelId);
      setNote(matched.note ?? '');
    }
    setErrorMessage(null);
    setFeedback(null);
  };

  const clearForm = () => {
    dirtyRef.current = true;
    setPattern('');
    setTargetModelId('');
    setNote('');
    setErrorMessage(null);
    setFeedback(null);
  };

  return {
    pattern,
    targetModelId,
    note,
    feedback,
    errorMessage,
    setFeedback,
    setErrorMessage,
    setUserPattern,
    setUserTarget,
    setUserNote,
    applyEditAlias,
    applyUnpricedModel,
    clearForm,
  };
}

export function ModelAliasesDialog({ open, onClose, prefillPattern, onSaved }: ModelAliasesDialogProps) {
  const idPrefix = useId();
  const targetInputRef = useRef<HTMLInputElement>(null);
  const utils = trpc.useUtils();
  const aliasesQuery = trpc.usageRouter.listAliases.useQuery(undefined, { enabled: open });
  const setAliasMutation = trpc.usageRouter.setAlias.useMutation();
  const deleteAliasMutation = trpc.usageRouter.deleteAlias.useMutation();

  const paidModels = useMemo(() => aliasesQuery.data?.paidModels ?? [], [aliasesQuery.data?.paidModels]);
  const aliases = useMemo(() => aliasesQuery.data?.aliases ?? [], [aliasesQuery.data?.aliases]);
  const unpricedModels = useMemo(() => aliasesQuery.data?.unpricedModels ?? [], [aliasesQuery.data?.unpricedModels]);

  const paidModelMap = useMemo(() => new Map(paidModels.map((model) => [model.modelId, model])), [paidModels]);
  const form = useAliasFormState(open, prefillPattern, aliases);
  const [deletingPattern, setDeletingPattern] = useState<string | null>(null);

  const selectedPaidModel = paidModelMap.get(form.targetModelId.trim()) ?? null;

  const invalidateUsageQueries = async () => {
    await Promise.all([utils.usageRouter.listAliases.invalidate(), utils.usageRouter.getDashboard.invalidate(), utils.usageRouter.getQuotas.invalidate()]);
    onSaved?.();
  };

  const handleUseUnpriced = (item: UnpricedModelRow) => {
    form.applyUnpricedModel(item);
    targetInputRef.current?.focus();
  };

  const handleEditAlias = (alias: AliasRow) => {
    form.applyEditAlias(alias);
    targetInputRef.current?.focus();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedPattern = form.pattern.trim();
    const trimmedTarget = form.targetModelId.trim();
    if (!trimmedPattern || !trimmedTarget) {
      form.setErrorMessage(uiText('usage.aliases.validationRequired'));
      return;
    }

    form.setErrorMessage(null);
    form.setFeedback(null);
    try {
      const result = await setAliasMutation.mutateAsync({
        pattern: trimmedPattern,
        targetModelId: trimmedTarget,
        note: form.note.trim() || null,
      });
      form.setFeedback(uiText('usage.aliases.savedFeedback', { count: result.repricedCount }));
      await invalidateUsageQueries();
    } catch (error) {
      form.setErrorMessage(formatAliasError(error));
    }
  };

  const handleDeleteAlias = async (targetPattern: string) => {
    form.setErrorMessage(null);
    form.setFeedback(null);
    setDeletingPattern(targetPattern);
    try {
      const result = await deleteAliasMutation.mutateAsync({ pattern: targetPattern });
      const key = result.restoredDefault ? 'usage.aliases.restoredFeedback' : 'usage.aliases.deletedFeedback';
      form.setFeedback(uiText(key, { count: result.repricedCount }));
      await invalidateUsageQueries();
    } catch (error) {
      form.setErrorMessage(formatAliasError(error));
    } finally {
      setDeletingPattern(null);
    }
  };

  const isMutating = setAliasMutation.isPending || deleteAliasMutation.isPending;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      pending={isMutating}
      title={uiText('usage.aliases.title')}
      description={uiText('usage.aliases.description')}
      footer={
        <Button variant="default" size="sm" onClick={onClose} disabled={isMutating}>
          {uiText('usage.aliases.close')}
        </Button>
      }
    >
      <Stack gap={16}>
        {aliasesQuery.isLoading ? (
          <InlineStatus compact>{uiText('usage.aliases.loading')}</InlineStatus>
        ) : aliasesQuery.isError ? (
          <InlineStatus tone="error" compact>
            {uiText('usage.aliases.loadError')}
          </InlineStatus>
        ) : (
          <>
            <UnpricedModelsSection models={unpricedModels} onSelectModel={handleUseUnpriced} />

            <AliasFormSection
              idPrefix={idPrefix}
              targetInputRef={targetInputRef}
              pattern={form.pattern}
              targetModelId={form.targetModelId}
              note={form.note}
              errorMessage={form.errorMessage}
              feedback={form.feedback}
              paidModels={paidModels}
              selectedPaidModel={selectedPaidModel}
              isMutating={isMutating}
              isSaving={setAliasMutation.isPending}
              onPatternChange={form.setUserPattern}
              onTargetChange={form.setUserTarget}
              onNoteChange={form.setUserNote}
              onClear={form.clearForm}
              onSubmit={(event) => void handleSubmit(event)}
            />

            <AliasesListSection
              aliases={aliases}
              paidModelMap={paidModelMap}
              deletingPattern={deletingPattern}
              onEdit={handleEditAlias}
              onDelete={(targetPattern) => void handleDeleteAlias(targetPattern)}
            />
          </>
        )}
      </Stack>
    </Dialog>
  );
}
