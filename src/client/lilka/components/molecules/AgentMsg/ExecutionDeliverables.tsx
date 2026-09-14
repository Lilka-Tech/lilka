import { useContext, useMemo, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { executionDeliverables, recordedFileInsideProject } from '@/client/lilka/utils/execution-deliverables';
import { redactPresentationText, redactPresentationValue } from '@/shared/helpers/presentation-redaction.helper';
import type { AgentMsgPart } from './AgentMsg.helpers';
import { ToolPayloadInspector } from './ToolPayloadInspector';
import { ToolPresentationSecretsContext } from './tool-presentation-secrets-context';

export function ExecutionDeliverables({
  parts,
  status,
  projectId,
}: {
  parts: AgentMsgPart[];
  status?: 'pending' | 'running' | 'completed' | 'error' | 'cancelled';
  projectId?: string | null;
}) {
  const secrets = useContext(ToolPresentationSecretsContext);
  const entries = useMemo(() => executionDeliverables(parts.flatMap((part) => (part.type === 'tool-call' ? [part.toolCall] : []))), [parts]);
  const [openedFile, setOpenedFile] = useState<{ path: string; content: string }>();
  const [feedback, setFeedback] = useState('');
  const [loading, setLoading] = useState(false);
  if (!entries.length || status === 'running' || status === 'pending' || !status) return null;
  const protect = (value: string) => redactPresentationText(value, secrets);
  const files = entries.filter((entry) => entry.kind === 'file');
  const validations = entries.filter((entry) => entry.kind === 'validation');
  const pending = entries.some((entry) => entry.kind === 'pending' || (entry.kind === 'validation' && !entry.passed)) || status !== 'completed';
  const openFile = async (path: string) => {
    if (!projectId || loading) return;
    setLoading(true);
    setFeedback('');
    setOpenedFile(undefined);
    try {
      const { trpcClient } = await import('@/client/lilka/service/index.js');
      const project = await trpcClient.projectRouter.queryProjectById.query({ id: projectId });
      const root = project?.localFolderPath;
      if (!root || !recordedFileInsideProject(path, root)) throw new Error(uiText('components.the.recorded.path.is.outside.this.project.s.current.936d4a'));
      const stat = await trpcClient.filesystemRouter.getFileStat.query({ path, projectRoot: root });
      if (!stat.isFile || stat.size > 2 * 1024 * 1024) throw new Error(uiText('components.preview.is.available.only.for.files.up.to.2.5de3a8'));
      const file = await trpcClient.filesystemRouter.readFile.query({ path, projectRoot: root });
      const content = file.stringContent ?? (typeof file.content === 'string' ? file.content : undefined);
      if (typeof content !== 'string') throw new Error(uiText('components.the.text.content.of.this.file.is.unavailable.9a095c'));
      setOpenedFile({ path, content: protect(content) });
    } catch (error) {
      setFeedback(protect(error instanceof Error ? error.message : uiText('components.could.not.open.the.file.63f1dc')));
    } finally {
      setLoading(false);
    }
  };
  return (
    <section
      aria-label={uiText('components.deliverables.from.this.run.5617da')}
      style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 10, display: 'grid', gap: 8, minWidth: 0 }}
    >
      <strong>{uiText('components.deliverables.from.this.run.5617da')}</strong>
      <span>
        {pending ? uiText('components.partial.result.some.items.remain.unresolved.8c78ce') : uiText('components.execution.completed.b1d51b')}{' '}
        {files.length > 0 && validations.length === 0
          ? uiText('components.no.validation.recorded.the.objective.has.not.been.validated.4d4304')
          : uiText('components.the.results.below.do.not.by.themselves.confirm.that.b1c0d3')}
      </span>
      <ul style={{ paddingLeft: 18, margin: 0, display: 'grid', gap: 8 }}>
        {entries.map((entry) => {
          const filePath = entry.path;
          return (
            <li key={`${entry.call.id ?? entry.label}:${filePath ?? entry.kind}`} style={{ overflowWrap: 'anywhere', minWidth: 0 }}>
              <span title={protect(entry.label)}>
                {entry.kind === 'pending'
                  ? uiText('components.pending.08dea5')
                  : entry.kind === 'validation'
                    ? entry.passed
                      ? uiText('components.validation.passed.055452')
                      : uiText('components.validation.failed.3f3e5d')
                    : ''}
                {protect(entry.path ? entry.label.replace(entry.path, entry.path.split('/').filter(Boolean).at(-1) ?? entry.path) : entry.label)}
              </span>
              {entry.kind === 'file' && entry.call.name !== 'file_delete' && filePath?.startsWith('/') && projectId ? (
                <button type="button" className="lk-btn lk-ghost lk-sm" disabled={loading} onClick={() => void openFile(filePath)}>
                  {uiText('components.open.file.3779cd')}
                </button>
              ) : null}
              <details>
                <summary>{uiText('components.view.recorded.result.0b5a40')}</summary>
                <ToolPayloadInspector
                  label={uiText('components.record.b6965e')}
                  value={JSON.stringify(
                    redactPresentationValue(
                      {
                        toolCallId: entry.call.id,
                        ferramenta: entry.call.name,
                        entrada: entry.call.input,
                        saida: entry.call.out,
                        erro: entry.call.errorMessage,
                        estado: entry.call.status,
                      },
                      secrets,
                    ),
                    null,
                    2,
                  )}
                />
              </details>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="lk-btn lk-ghost lk-sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(
              protect(
                entries
                  .map(
                    (entry) =>
                      `${entry.kind === 'validation' ? (entry.passed ? uiText('components.passed.195273') : uiText('components.failed.af8f18')) : entry.kind === 'pending' ? uiText('components.pending.87d9a8') : uiText('components.recorded.3a7c6d')}: ${entry.label}\n${entry.call.out ?? uiText('components.no.result.recorded.2ada37')}`,
                  )
                  .join('\n\n'),
              ),
            );
            setFeedback(uiText('components.result.copied.10fc45'));
          } catch {
            setFeedback(uiText('components.could.not.copy.the.result.a43865'));
          }
        }}
      >
        {uiText('components.copy.result.76021b')}
      </button>
      {loading && <span role="status">{uiText('components.opening.file.b6a1c5')}</span>}
      {feedback && <span role="status">{feedback}</span>}
      {openedFile && (
        <section aria-label={uiText('components.deliverable.file.05f607')} style={{ minWidth: 0 }}>
          <strong>{protect(openedFile.path)}</strong>
          <p>{uiText('components.current.file.content.it.may.have.changed.since.this.235538')}</p>
          <button type="button" className="lk-btn lk-ghost lk-sm" onClick={() => setOpenedFile(undefined)}>
            {uiText('components.close.file.100f02')}
          </button>
          <ToolPayloadInspector label={uiText('components.file.aaf389')} value={openedFile.content} />
        </section>
      )}
    </section>
  );
}
