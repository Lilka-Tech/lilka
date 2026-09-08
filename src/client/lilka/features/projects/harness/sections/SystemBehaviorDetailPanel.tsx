import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { projectAgenciesPath, projectHarnessWorkshopPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';

type BehaviorKey = 'context-compression' | 'conversation-title' | 'memory-extraction' | 'self-improvement' | 'streaming-status';
const agencyNames = { 'conversation-title': 'Conversation Titles', 'memory-extraction': 'Memory Extraction', 'self-improvement': 'Self Improvement' };
export function SystemBehaviorDetailPanel({ behaviorKey, fixedProjectId }: { behaviorKey: BehaviorKey; fixedProjectId?: string | null }) {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const projectId = fixedProjectId ?? '';
  const query = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const legacy = trpc.systemBehaviorRouter.queryCompressionPromptAlternatives.useQuery(
    { projectId },
    { enabled: Boolean(projectId) && behaviorKey === 'context-compression' },
  );
  const behavior = query.data?.find((item) => item.key === behaviorKey);
  const [enabled, setEnabled] = useState(false);
  const [prompts, setPrompts] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const update = trpc.systemBehaviorRouter.updateSystemBehavior.useMutation();
  const restore = trpc.systemBehaviorRouter.restoreSystemBehavior.useMutation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing scope must clear drafts and messages even before new query data arrives.
  useEffect(() => {
    setMessage(null);
    setEnabled(behavior?.enabled ?? false);
    setPrompts(behavior?.prompts ?? {});
  }, [behavior, projectId, behaviorKey]);
  if (!projectId) return <InlineStatus compact>Selecione um projeto no Harness.</InlineStatus>;
  if (!behavior) return <InlineStatus compact>{query.isError ? 'Falha ao carregar comportamento.' : 'Carregando comportamento…'}</InlineStatus>;
  if (behaviorKey in agencyNames)
    return (
      <section style={{ display: 'grid', gap: 12, maxWidth: 760 }}>
        <strong>{behavior.name}</strong>
        <p>
          Este comportamento é gerenciado pela agência correspondente: etapas, instruções e execução são configuradas na agência e nos seus triggers. Para
          geração automática, configure o trigger manualmente no Harness.
        </p>
        <p>
          Recomendamos a agência default do Lilka: {agencyNames[behaviorKey as keyof typeof agencyNames]}. Se ela ainda não estiver no projeto, instale-a pelo
          catálogo de agências.
        </p>
        <Button size="sm" onClick={() => navigate(projectAgenciesPath(projectId))}>
          Gerenciar agências deste projeto
        </Button>
      </section>
    );
  const status = behaviorKey === 'streaming-status';
  const generated = prompts.mode === 'agent';
  const save = async (reset = false) => {
    const targetProject = projectId;
    try {
      if (reset) await restore.mutateAsync({ behaviorKey, projectId: targetProject, expectedRevision: behavior.promptRevision ?? undefined });
      else await update.mutateAsync({ behaviorKey, projectId: targetProject, enabled, prompts, expectedRevision: behavior.promptRevision ?? undefined });
      await utils.systemBehaviorRouter.querySystemBehaviors.invalidate({ projectId: targetProject });
      setMessage('Configuração salva neste projeto.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha ao salvar. Recarregue antes de tentar novamente.');
    }
  };
  return (
    <section style={{ display: 'grid', gap: 16, maxWidth: 920 }}>
      <strong>{behavior.name}</strong>
      <p>
        {status
          ? 'Escolha frases fixas ou mensagens criadas por um agente auxiliar.'
          : 'Um único prompt orienta a compactação do histórico, a preparação do contexto e o resumo de ferramentas.'}
      </p>
      <label>
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Habilitado neste projeto
      </label>
      {status && (
        <label>
          Mensagens de atividade
          <select
            aria-label="Modo de mensagens de atividade"
            style={inputStyle}
            value={generated ? 'agent' : 'fixed'}
            onChange={(event) => setPrompts((current) => ({ ...current, mode: event.target.value }))}
          >
            <option value="fixed">Mensagens fixas</option>
            <option value="agent">Mensagens geradas por agente</option>
          </select>
        </label>
      )}
      {!status || generated ? (
        <>
          <label>
            Prompt do agente fixo
            <textarea
              style={{ ...inputStyle, minHeight: 220, fontFamily: 'var(--lk-ff-mono)' }}
              value={prompts.prompt ?? ''}
              onChange={(event) => setPrompts((current) => ({ ...current, prompt: event.target.value }))}
            />
          </label>
          {!status && Boolean(legacy.data?.alternatives.length) && (
            <div style={{ display: 'grid', gap: 8 }}>
              <small>
                Na migração, o prompt de {legacy.data?.selectedVariant ?? 'conversa'} foi escolhido. As variantes anteriores foram preservadas. Escolha uma
                alternativa para carregá-la no editor e clique em Salvar para aplicá-la.
              </small>
              <label>
                Recuperar variante anterior
                <select
                  aria-label="Recuperar variante de compressão"
                  style={inputStyle}
                  value=""
                  onChange={(event) => {
                    const alternative = legacy.data?.alternatives.find((item) => item.key === event.target.value);
                    if (alternative) setPrompts((current) => ({ ...current, prompt: alternative.prompt }));
                  }}
                >
                  <option value="">Selecionar variante…</option>
                  {legacy.data?.alternatives.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <small>O contexto da execução é anexado automaticamente. Alterações passam a valer na próxima chamada.</small>
          {status && (
            <Button size="sm" variant="ghost" onClick={() => navigate(projectHarnessWorkshopPath(projectId, 'agents'))}>
              Configurar o modelo do agente Activity Messages
            </Button>
          )}
        </>
      ) : (
        ['connecting', 'compacting', 'reasoning', 'toolCalling', 'generating'].map((key) => (
          <label key={key}>
            {{ connecting: 'Conexão', compacting: 'Compressão', reasoning: 'Raciocínio', toolCalling: 'Ferramentas ({tool})', generating: 'Resposta' }[key]} —
            uma frase por linha
            <textarea
              rows={3}
              style={inputStyle}
              value={prompts[key] ?? ''}
              onChange={(event) => setPrompts((current) => ({ ...current, [key]: event.target.value }))}
            />
          </label>
        ))
      )}
      {message && <InlineStatus compact>{message}</InlineStatus>}
      <div style={{ display: 'flex', gap: 8 }}>
        <Button size="sm" disabled={update.isPending || restore.isPending} onClick={() => void save()}>
          Salvar
        </Button>
        <Button size="sm" variant="ghost" disabled={update.isPending || restore.isPending} onClick={() => void save(true)}>
          Restaurar padrão
        </Button>
      </div>
    </section>
  );
}
