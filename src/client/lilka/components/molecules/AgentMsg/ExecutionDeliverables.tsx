import { useContext, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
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
      if (!root || !recordedFileInsideProject(path, root))
        throw new Error('O caminho registrado não pertence à pasta atual deste projeto. Consulte o resultado da execução.');
      const stat = await trpcClient.filesystemRouter.getFileStat.query({ path, projectRoot: root });
      if (!stat.isFile || stat.size > 2 * 1024 * 1024) throw new Error('Visualização disponível apenas para arquivos de até 2 MiB.');
      const file = await trpcClient.filesystemRouter.readFile.query({ path, projectRoot: root });
      const content = file.stringContent ?? (typeof file.content === 'string' ? file.content : undefined);
      if (typeof content !== 'string') throw new Error('O conteúdo textual deste arquivo não está disponível.');
      setOpenedFile({ path, content: protect(content) });
    } catch (error) {
      setFeedback(protect(error instanceof Error ? error.message : 'Não foi possível abrir o arquivo.'));
    } finally {
      setLoading(false);
    }
  };
  return (
    <section
      aria-label={uiText('ui.entregaveis.desta.execucao.15d4b4')}
      style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 10, display: 'grid', gap: 8, minWidth: 0 }}
    >
      <strong>{uiText('ui.entregaveis.desta.execucao.532b3a')}</strong>
      <span>
        {pending ? 'Resultado parcial · há pendências.' : 'Execução concluída.'}{' '}
        {files.length > 0 && validations.length === 0
          ? 'Validação não registrada; objetivo ainda não validado.'
          : 'Os resultados abaixo não atestam, por si só, o objetivo completo.'}
      </span>
      <ul style={{ paddingLeft: 18, margin: 0, display: 'grid', gap: 8 }}>
        {entries.map((entry) => (
          <li key={entry.call.id ?? `${entry.kind}:${entry.label}`} style={{ overflowWrap: 'anywhere', minWidth: 0 }}>
            <span title={protect(entry.label)}>
              {entry.kind === 'pending' ? 'Pendente: ' : entry.kind === 'validation' ? (entry.passed ? 'Validação passou: ' : 'Validação não passou: ') : ''}
              {protect(entry.path ? entry.label.replace(entry.path, entry.path.split('/').filter(Boolean).at(-1) ?? entry.path) : entry.label)}
            </span>
            {entry.kind === 'file' && entry.call.name !== 'file_delete' && entry.path?.startsWith('/') && projectId && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={loading}
                onClick={() => {
                  const p = entry.path;
                  if (p) void openFile(p);
                }}
              >
                {uiText('ui.abrir.arquivo.cbdb79')}
              </Button>
            )}
            <details>
              <summary>{uiText('ui.ver.resultado.registrado.6ef143')}</summary>
              <ToolPayloadInspector
                label={uiText('ui.registro.9dbdc4')}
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
        ))}
      </ul>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(
              protect(
                entries
                  .map(
                    (entry) =>
                      `${entry.kind === 'validation' ? (entry.passed ? 'Passou' : 'Não passou') : entry.kind === 'pending' ? 'Pendente' : 'Registrado'}: ${entry.label}\n${entry.call.out ?? 'Sem resultado registrado'}`,
                  )
                  .join('\n\n'),
              ),
            );
            setFeedback('Resultado copiado.');
          } catch {
            setFeedback('Não foi possível copiar o resultado.');
          }
        }}
      >
        {uiText('ui.copiar.resultado.32d630')}
      </Button>
      {loading && <span role="status">{uiText('ui.abrindo.arquivo.fca374')}</span>}
      {feedback && <span role="status">{feedback}</span>}
      {openedFile && (
        <section aria-label={uiText('ui.arquivo.do.entregavel.015bfe')} style={{ minWidth: 0 }}>
          <strong>{protect(openedFile.path)}</strong>
          <p>{uiText('ui.conteudo.atual.do.arquivo.pode.ter.mudado..a2f043')}</p>
          <Button type="button" variant="ghost" size="sm" onClick={() => setOpenedFile(undefined)}>
            {uiText('ui.fechar.arquivo.a82927')}
          </Button>
          <ToolPayloadInspector label={uiText('ui.arquivo.2232e9')} value={openedFile.content} />
        </section>
      )}
    </section>
  );
}
