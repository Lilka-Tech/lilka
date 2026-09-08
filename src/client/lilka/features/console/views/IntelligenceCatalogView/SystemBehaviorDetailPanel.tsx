import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

type BehaviorKey = 'context-compression' | 'conversation-title' | 'memory-extraction' | 'self-improvement' | 'streaming-status';
export function SystemBehaviorDetailPanel({ behaviorKey, fixedProjectId }: { behaviorKey: BehaviorKey; fixedProjectId?: string | null }) {
  const utils = trpc.useUtils();
  const projects = trpc.projectRouter.queryProjects.useQuery();
  const agents = trpc.agentRouter.queryAgents.useQuery();
  const [projectId, setProjectId] = useState<string>(fixedProjectId ?? '');
  const query = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery(projectId ? { projectId } : undefined);
  const behavior = query.data?.find((item) => item.key === behaviorKey);
  const [enabled, setEnabled] = useState(false);
  const [prompts, setPrompts] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const update = trpc.systemBehaviorRouter.updateSystemBehavior.useMutation();
  const restore = trpc.systemBehaviorRouter.restoreSystemBehavior.useMutation();
  const updateAgent = trpc.agentRouter.updateAgent.useMutation();

  useEffect(() => {
    if (!behavior) return;
    setEnabled(behavior.enabled);
    setPrompts(behavior.prompts);
  }, [behavior]);

  useEffect(() => {
    if (fixedProjectId !== undefined) setProjectId(fixedProjectId ?? '');
  }, [fixedProjectId]);

  const titleAgent = useMemo(() => (agents.data ?? []).find((agent) => agent.name === 'Conversation Titler' && !agent.scopeProjectId), [agents.data]);

  const save = async () => {
    if (!behavior) return;
    setMessage(null);
    const saved = await update.mutateAsync({ behaviorKey, projectId: projectId || null, enabled, prompts });
    if (behaviorKey === 'conversation-title' && !projectId && titleAgent) {
      await updateAgent.mutateAsync({ id: titleAgent.id, systemPrompt: saved.prompts.title });
    }
    if (behaviorKey === 'conversation-title' && projectId && titleAgent) {
      const projectAgent = (agents.data ?? []).find((agent) => agent.scopeProjectId === projectId && agent.name === 'Conversation Titler');
      if (projectAgent) await updateAgent.mutateAsync({ id: projectAgent.id, systemPrompt: saved.prompts.title });
    }
    await Promise.all([
      utils.systemBehaviorRouter.querySystemBehaviors.invalidate(),
      utils.agentRouter.queryAgents.invalidate(),
      projectId ? utils.triggerRouter.queryTriggers.invalidate({ projectId }) : Promise.resolve(),
    ]);
    const missingProjectAgent =
      behaviorKey === 'conversation-title' &&
      Boolean(projectId) &&
      enabled &&
      !(agents.data ?? []).some((agent) => agent.scopeProjectId === projectId && agent.name === 'Conversation Titler');
    setMessage(
      missingProjectAgent
        ? 'Configuração salva. Instale o Conversation Titler no projeto e crie o trigger manualmente para executar a geração de títulos.'
        : 'Configuração salva. Triggers não foram alterados.',
    );
  };

  const restoreDefaults = async () => {
    await restore.mutateAsync({ behaviorKey, projectId: projectId || null });
    await utils.systemBehaviorRouter.querySystemBehaviors.invalidate();
    setMessage(projectId ? 'Override removido. Triggers não foram alterados.' : 'Padrão restaurado. Triggers não foram alterados.');
  };

  if (!behavior) return <InlineStatus compact>{query.isError ? 'Falha ao carregar comportamento.' : 'Carregando comportamento…'}</InlineStatus>;
  const compressionGloballyBlocked = behaviorKey === 'context-compression' && Boolean(projectId) && !behavior.globalEnabled;
  const isStreamingStatus = behaviorKey === 'streaming-status';
  const phraseGroups = [
    { key: 'connecting', label: 'Preparação e conexão' },
    { key: 'compacting', label: 'Compressão de contexto' },
    { key: 'reasoning', label: 'Raciocínio' },
    { key: 'toolCalling', label: 'Uso de ferramentas', hint: 'Use {tool} para inserir o nome da ferramenta.' },
    { key: 'generating', label: 'Geração da resposta' },
  ] as const;

  const updatePhrase = (group: string, index: number, value: string) => {
    const phrases = (prompts[group] ?? '').split('\n');
    phrases[index] = value;
    setPrompts((current) => ({ ...current, [group]: phrases.join('\n') }));
  };

  const addPhrase = (group: string) => {
    const phrases = (prompts[group] ?? '').split('\n').filter(Boolean);
    setPrompts((current) => ({ ...current, [group]: [...phrases, 'Nova mensagem'].join('\n') }));
  };

  const removePhrase = (group: string, index: number) => {
    const phrases = (prompts[group] ?? '').split('\n').filter(Boolean);
    if (phrases.length <= 1) return;
    setPrompts((current) => ({ ...current, [group]: phrases.filter((_, phraseIndex) => phraseIndex !== index).join('\n') }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 920 }}>
      <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 10, background: 'var(--lk-panel)' }}>
        <div style={{ fontWeight: 700 }}>{behavior.name}</div>
        <p style={{ color: 'var(--lk-fg-3)', fontSize: 13 }}>{behavior.description}</p>
        <InlineStatus compact tone={behavior.enabled ? 'success' : 'warning'}>
          {behavior.enabled ? 'Ativo' : behavior.disabledEffect}
        </InlineStatus>
        {behaviorKey === 'memory-extraction' || behaviorKey === 'self-improvement' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8, marginTop: 12 }}>
            <InlineStatus compact>{behavior.configuredTriggerCount} trigger(s) configurado(s)</InlineStatus>
            <InlineStatus compact tone={behavior.activeTriggerCount > 0 ? 'success' : 'warning'}>
              {behavior.activeTriggerCount} trigger(s) ativo(s)
            </InlineStatus>
            {behavior.blockedReason ? (
              <InlineStatus compact tone="warning">
                {behavior.blockedReason}
              </InlineStatus>
            ) : null}
          </div>
        ) : null}
      </div>

      {!isStreamingStatus && fixedProjectId === undefined ? (
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
          Escopo
          <select value={projectId} onChange={(event) => setProjectId(event.target.value)} style={{ ...inputStyle, maxWidth: 360 }}>
            <option value="">Global</option>
            {(projects.data ?? []).map((project) => (
              <option key={project.id} value={project.id}>
                {project.emoji ?? '📁'} {project.name}
              </option>
            ))}
          </select>
        </label>
      ) : isStreamingStatus ? (
        <InlineStatus compact>Configuração global aplicada a todas as conversas.</InlineStatus>
      ) : (
        <InlineStatus compact>
          {fixedProjectId ? 'Escopo fixo: este projeto. O padrão global permanece somente leitura nesta tela.' : 'Escopo fixo: runtime global.'}
        </InlineStatus>
      )}

      {!isStreamingStatus ? (
        <label className="lk-checkbox-label" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <input
            className="lk-checkbox"
            type="checkbox"
            checked={enabled}
            disabled={compressionGloballyBlocked || (behaviorKey === 'conversation-title' && !projectId)}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          Habilitado neste escopo
        </label>
      ) : null}
      {behaviorKey === 'memory-extraction' || behaviorKey === 'self-improvement' ? (
        <InlineStatus compact>
          Desabilitar pausa imediatamente os schedules deste escopo. Reabilitar não reativa triggers; a ativação continua sendo explícita no Harness.
        </InlineStatus>
      ) : null}
      {compressionGloballyBlocked ? <InlineStatus tone="warning">Compaction indisponível: desativada globalmente no Intelligence.</InlineStatus> : null}

      {isStreamingStatus
        ? phraseGroups.map((group) => {
            const phrases = (prompts[group.key] ?? '').split('\n').filter(Boolean);
            return (
              <section key={group.key} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 650 }}>{group.label}</div>
                  {'hint' in group ? <div style={{ color: 'var(--lk-fg-3)', fontSize: 11 }}>{group.hint}</div> : null}
                </div>
                {phrases.map((phrase, index) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: phrases are ordered, controlled inputs without persisted IDs
                    key={`${group.key}-${index}`}
                    style={{ display: 'flex', gap: 8 }}
                  >
                    <input
                      aria-label={`${group.label} ${index + 1}`}
                      value={phrase}
                      onChange={(event) => updatePhrase(group.key, index, event.target.value)}
                      style={{ ...inputStyle, flex: 1 }}
                    />
                    <Button variant="ghost" size="sm" disabled={phrases.length <= 1} onClick={() => removePhrase(group.key, index)}>
                      Remover
                    </Button>
                  </div>
                ))}
                <div>
                  <Button variant="ghost" size="sm" onClick={() => addPhrase(group.key)}>
                    Adicionar frase
                  </Button>
                </div>
              </section>
            );
          })
        : Object.entries(prompts).map(([name, value]) => (
            <label key={name} style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
              Prompt · {name}
              <textarea
                value={value}
                onChange={(event) => setPrompts((current) => ({ ...current, [name]: event.target.value }))}
                rows={10}
                style={{ ...inputStyle, height: 'auto', minHeight: 160, resize: 'vertical', padding: 12, fontFamily: 'var(--lk-ff-mono)' }}
              />
            </label>
          ))}

      {behaviorKey === 'conversation-title' && !projectId ? (
        <InlineStatus compact>O titulador só executa por um trigger criado manualmente no projeto. O Intelligence não cria nem altera triggers.</InlineStatus>
      ) : behaviorKey === 'conversation-title' ? (
        <InlineStatus compact>
          Habilitar disponibiliza o comportamento e o prompt neste projeto. Instale o Conversation Titler e configure o trigger manualmente no Harness.
        </InlineStatus>
      ) : null}
      {message ? (
        <InlineStatus tone="success" compact>
          {message}
        </InlineStatus>
      ) : null}
      <div style={{ display: 'flex', gap: 8 }}>
        <Button
          variant="primary"
          size="sm"
          disabled={update.isPending || (behaviorKey === 'conversation-title' && enabled && !projectId)}
          onClick={() => void save()}
        >
          Salvar
        </Button>
        <Button variant="ghost" size="sm" disabled={restore.isPending} onClick={() => void restoreDefaults()}>
          Restaurar padrão
        </Button>
      </div>
    </div>
  );
}
