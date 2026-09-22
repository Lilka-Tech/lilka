import { useEffect, useRef, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

/** A suspended closed run resumes in-place; submitted values are validated again by the server. */
export function ClosedRunInput({ conversationId }: { conversationId: string }) {
  const utils = trpc.useUtils();
  const runQuery = trpc.messageRouter.queryLatestConversationGeneration.useQuery({ conversationId }, { refetchInterval: 1000 });
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string>();
  const resume = trpc.messageRouter.resumeClosedExecution.useMutation({
    onSuccess: async () => {
      setValues({});
      setError(undefined);
      await runQuery.refetch();
      await utils.conversationRouter.invalidate();
    },
    onError: (failure) => setError(failure.message),
  });
  const run = runQuery.data;
  const refreshedCompletion = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (run?.runId && run.executorKind === 'closed' && run.status === 'completed' && refreshedCompletion.current !== run.runId) {
      refreshedCompletion.current = run.runId;
      void utils.conversationRouter.invalidate();
    }
  }, [run?.executorKind, run?.status, run?.runId, utils]);
  if (run?.status !== 'waiting_input' || !run.waitingInput) return null;
  const waiting = run.waitingInput;
  const properties = waiting.schema.properties as Record<string, { type?: string; title?: string; enum?: unknown[] }>;
  return (
    <form
      aria-label={uiText('operational.operationalInput')}
      style={{ minWidth: 0, padding: 16, display: 'grid', gap: 8 }}
      onSubmit={(event) => {
        event.preventDefault();
        const submitted: Record<string, unknown> = {};
        try {
          for (const field of waiting.fields) {
            const definition = properties[field] ?? {};
            const value = values[field];
            submitted[field] = definition.enum
              ? definition.enum[Number(value)]
              : definition.type === 'boolean'
                ? value === 'true'
                : definition.type === 'number' || definition.type === 'integer'
                  ? Number(value)
                  : definition.type === 'object' || definition.type === 'array'
                    ? JSON.parse(String(value))
                    : value;
          }
          resume.mutate({
            runId: run.runId,
            expectedVersion: waiting.version,
            values: submitted,
          });
        } catch {
          setError('Enter valid JSON for the structured field.');
        }
      }}
    >
      <strong>{uiText('operational.inputToContinue')}</strong>
      {waiting.fields.map((field) => {
        const definition = properties[field] ?? {};
        const options = definition.enum ?? (definition.type === 'boolean' ? [false, true] : undefined);
        const id = `closed-input-${waiting.requestId}-${field}`;
        return (
          <label key={`${waiting.requestId}:${field}`} htmlFor={id} style={{ display: 'grid', gap: 4 }}>
            {definition.title ?? field}
            {options ? (
              <select
                id={id}
                required
                aria-label={definition.title ?? field}
                value={String(values[field] ?? '')}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    [field]: event.target.value,
                  }))
                }
              >
                <option value="">{uiText('operational.selectValue')}</option>
                {options.map((option, index) => (
                  <option key={JSON.stringify(option)} value={definition.enum ? index : String(option)}>
                    {String(option)}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={id}
                required
                style={{ minWidth: 0 }}
                type={definition.type === 'integer' || definition.type === 'number' ? 'number' : 'text'}
                step={definition.type === 'integer' ? 1 : 'any'}
                value={String(values[field] ?? '')}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    [field]: event.target.value,
                  }))
                }
              />
            )}
          </label>
        );
      })}
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" disabled={resume.isPending}>
        {uiText('operational.resumeOperation')}
      </button>
    </form>
  );
}
