import { type CSSProperties, useCallback, useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog/ConfirmDialog';
import { FolderPickerDialog } from '@/client/lilka/components/molecules/FolderPickerDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { consoleSectionPath } from '@/client/lilka/layouts/ConsoleSidebar';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

type FormSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

const fieldGroupStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  width: '100%',
  minWidth: 0,
};

const labelStyle: CSSProperties = {
  display: 'block',
  maxWidth: '100%',
  fontSize: 12,
  fontWeight: 600,
  lineHeight: '20px',
  color: 'var(--lk-fg-2)',
  overflowWrap: 'anywhere',
};

const helperStyle: CSSProperties = {
  margin: 0,
  maxWidth: '65ch',
  fontSize: 11.5,
  lineHeight: '20px',
  color: 'var(--lk-fg-3)',
  overflowWrap: 'anywhere',
};

const inputStyle: CSSProperties = {
  minHeight: 0,
  minWidth: 0,
  borderRadius: 'var(--lk-r-sm)',
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  padding: '0 10px',
  fontSize: 12.5,
  lineHeight: '20px',
  color: 'var(--lk-fg)',
  outline: 'none',
  height: 34,
  width: '100%',
  boxSizing: 'border-box',
};

const folderRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
};

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
  paddingTop: 8,
  borderTop: '1px solid var(--lk-border)',
  marginTop: 4,
};

const footerHintStyle: CSSProperties = {
  flex: '1 1 180px',
  minWidth: 0,
};

const idleHintStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.45,
};

const compactButtonStyle: CSSProperties = { minHeight: 32, height: 32 };

const dangerCardStyle: CSSProperties = {
  border: '1px solid color-mix(in oklab, var(--lk-err) 40%, var(--lk-border))',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const dangerRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  minWidth: 0,
};

const dangerSeparatorStyle: CSSProperties = {
  borderTop: '1px solid var(--lk-border)',
  marginTop: 12,
  paddingTop: 20,
};

const harnessGitCardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const harnessStateCopy = {
  unconfigured: { label: 'Não configurado', tone: 'info' as const },
  valid: { label: 'Sincronizado com o Git', tone: 'success' as const },
  dirty: { label: 'Alterações aguardando revisão no Git', tone: 'warning' as const },
  conflicted: { label: 'Conflito Git no harness', tone: 'error' as const },
  incompatible: { label: 'Harness incompatível', tone: 'error' as const },
  'pending-review': { label: 'Mudanças executáveis aguardando confiança', tone: 'warning' as const },
} as const;

/**
 * Inner content for the General harness section.
 * Combines project config and danger zone — HarnessContentShell provides the outer card/header.
 */
export function HarnessGeneralContent() {
  const utils = trpc.useUtils();
  const navigate = useNavigate();
  const { projectId, project, refetch } = useActiveProject();
  const fieldPrefix = `proj-config-${useId().replace(/:/g, '')}`;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [localFolderPath, setLocalFolderPath] = useState('');
  const [recordingsTtlDays, setRecordingsTtlDays] = useState('');
  const [useRtk, setUseRtk] = useState(false);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [orphanedHarnessPath, setOrphanedHarnessPath] = useState<string | null>(null);
  const [confirmSharingEnable, setConfirmSharingEnable] = useState(false);
  const [preservedHarnessPath, setPreservedHarnessPath] = useState<string | null>(null);

  useEffect(() => {
    if (!project) return;
    setName(project.name ?? '');
    setDescription(project.description ?? '');
    setLocalFolderPath(project.localFolderPath ?? '');
    setRecordingsTtlDays(project.recordingsTtlDays ? String(project.recordingsTtlDays) : '');
    setUseRtk(project.useRtk ?? false);
  }, [project]);

  const isDirty = Boolean(
    project &&
      (name.trim() !== (project.name ?? '') ||
        description.trim() !== (project.description ?? '') ||
        localFolderPath.trim() !== (project.localFolderPath ?? '') ||
        useRtk !== (project.useRtk ?? false) ||
        (recordingsTtlDays.trim() || null) !== (project.recordingsTtlDays ? String(project.recordingsTtlDays) : null)),
  );

  const updateMutation = trpc.projectRouter.updateProject.useMutation({
    onSuccess: async (updated) => {
      setOrphanedHarnessPath(updated?.orphanedHarnessPath ?? null);
      await Promise.all([refetch(), utils.harnessRouter.status.invalidate({ id: projectId })]);
      setLastSavedAt(Date.now());
    },
  });

  const deleteMutation = trpc.projectRouter.deleteProject.useMutation({
    onSuccess: () => navigate('/projects'),
  });

  const harnessStatus = trpc.harnessRouter.status.useQuery(
    { id: projectId },
    { enabled: Boolean(projectId && (project?.localFolderPath || project?.harnessRepositoryPath)) },
  );
  const [acpBindings, setAcpBindings] = useState<Record<string, string>>({});
  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useEffect(() => setAcpBindings({}), [projectId]);
  const requiredAcps = harnessStatus.data?.reconciliation?.acpBindings ?? [];
  const localAcps = trpc.acpRouter.queryAcpProviders.useQuery(undefined, { enabled: requiredAcps.length > 0 });
  const availableLocalAcps = (localAcps.data ?? []).flatMap((provider) =>
    typeof provider.id === 'string' && typeof provider.name === 'string' ? [{ id: provider.id, name: provider.name }] : [],
  );
  const hasUnboundAcp = requiredAcps.some((item) => !availableLocalAcps.some((provider) => provider.id === (acpBindings[item.ref] ?? item.localId)));
  const setSharing = trpc.harnessRouter.setSharing.useMutation({
    onSuccess: async (result) => {
      setConfirmSharingEnable(false);
      setPreservedHarnessPath(result.preservedHarnessPath ?? null);
      await harnessStatus.refetch();
      refetch();
    },
  });
  const reconcileHarness = trpc.harnessRouter.reconcile.useMutation({
    onSuccess: async () => {
      await utils.invalidate();
      setAcpBindings({});
    },
  });
  const decideTrust = trpc.harnessRouter.decideTrust.useMutation({
    onSuccess: async () => {
      await harnessStatus.refetch();
    },
  });

  const [harnessRepoPath, setHarnessRepoPath] = useState('');
  const [harnessRepoPickerOpen, setHarnessRepoPickerOpen] = useState(false);
  const setHarnessRepository = trpc.harnessRouter.setHarnessRepository.useMutation({
    onSuccess: async (result) => {
      setOrphanedHarnessPath(result.orphanedHarnessPath ?? null);
      await harnessStatus.refetch();
      refetch();
    },
  });

  useEffect(() => {
    setHarnessRepoPath(project?.harnessRepositoryPath ?? '');
  }, [project?.harnessRepositoryPath]);

  const saveStatus: FormSaveStatus = updateMutation.isPending
    ? 'saving'
    : updateMutation.isError
      ? 'error'
      : isDirty
        ? 'dirty'
        : lastSavedAt != null
          ? 'saved'
          : 'idle';

  const saveLabel = saveStatus === 'saving' ? 'Salvando...' : saveStatus === 'saved' ? 'Salvo' : 'Salvar alterações';

  const canSave = isDirty && saveStatus !== 'saving';

  const handleSave = useCallback(() => {
    if (!projectId || !canSave) return;

    const trimmedTtl = recordingsTtlDays.trim();
    updateMutation.mutate({
      id: projectId,
      name: name.trim() || undefined,
      emoji: null,
      description: description.trim() || null,
      localFolderPath: localFolderPath.trim() || null,
      recordingsTtlDays: trimmedTtl ? Number.parseInt(trimmedTtl, 10) : null,
      useRtk,
    });
  }, [projectId, canSave, name, description, localFolderPath, recordingsTtlDays, useRtk, updateMutation]);

  const handleDelete = useCallback(() => {
    if (!projectId) return;
    deleteMutation.mutate({ id: projectId });
  }, [projectId, deleteMutation]);

  const clearSaveError = useCallback(() => {
    if (updateMutation.isError) updateMutation.reset();
  }, [updateMutation]);

  if (!project) return null;

  return (
    <>
      {/* Config section */}
      <FormField
        id={`${fieldPrefix}-name`}
        label="Nome do projeto"
        placeholder="Ex: Planejamento Q3"
        value={name}
        onChange={(e) => {
          clearSaveError();
          setName(e.target.value);
        }}
        maxLength={100}
      />

      <div style={fieldGroupStyle}>
        <label htmlFor={`${fieldPrefix}-localFolderPath`}>
          <span style={labelStyle}>Pasta local</span>
        </label>
        <div style={folderRowStyle}>
          <input
            id={`${fieldPrefix}-localFolderPath`}
            placeholder="Ex: ~/Projetos/MeuApp"
            value={localFolderPath}
            onChange={(e) => {
              clearSaveError();
              setLocalFolderPath(e.target.value);
            }}
            style={{ ...inputStyle, flex: 1 }}
          />
          <Button
            type="button"
            variant="default"
            size="sm"
            iconOnly
            style={{ ...compactButtonStyle, width: 34 }}
            onClick={() => setFolderPickerOpen(true)}
            aria-label="Escolher pasta"
          >
            <Icon name="FolderOpen" size="sm" />
          </Button>
        </div>
        <p style={helperStyle}>
          {project.workspaceKind === 'repository_container'
            ? `Workspace lógico com ${project.gitRepositories.length} repositório(s). Cada chat ou task pode usar o checkout principal, um worktree existente ou um novo worktree.`
            : 'Selecione a raiz de um repositório Git ou uma pasta cujos repositórios estejam em filhos diretos.'}
        </p>
      </div>

      <FolderPickerDialog
        isOpen={folderPickerOpen}
        initialPath={localFolderPath || undefined}
        onSelect={(path) => {
          clearSaveError();
          setLocalFolderPath(path);
          setFolderPickerOpen(false);
        }}
        onCancel={() => setFolderPickerOpen(false)}
      />

      <FolderPickerDialog
        isOpen={harnessRepoPickerOpen}
        initialPath={harnessRepoPath || undefined}
        onSelect={(path) => {
          setHarnessRepoPath(path);
          setHarnessRepoPickerOpen(false);
        }}
        onCancel={() => setHarnessRepoPickerOpen(false)}
      />

      <FormField
        id={`${fieldPrefix}-recordingsTtlDays`}
        label="TTL de gravações (dias)"
        placeholder="Ex: 30"
        type="number"
        value={recordingsTtlDays}
        onChange={(e) => {
          clearSaveError();
          setRecordingsTtlDays(e.target.value);
        }}
        helperText="Opcional. Quantidade de dias para manter as gravações antes de serem deletadas automaticamente."
      />

      <Toggle
        on={useRtk}
        disabled={updateMutation.isPending}
        onChange={(next) => {
          clearSaveError();
          setUseRtk(next);
        }}
        label="Filtrar saída de terminal com RTK"
        helpText="Prefixa comandos run_shell com RTK para reduzir o volume de saída enviado à IA. Requer RTK instalado nesta máquina."
        ariaLabel="Usar RTK neste projeto"
      />

      <div style={fieldGroupStyle}>
        <label htmlFor={`${fieldPrefix}-description`}>
          <span style={labelStyle}>Descrição</span>
        </label>
        <textarea
          id={`${fieldPrefix}-description`}
          placeholder="O que esse projeto reúne?"
          value={description}
          onChange={(e) => {
            clearSaveError();
            setDescription(e.target.value);
          }}
          maxLength={500}
          rows={3}
          style={{
            ...inputStyle,
            height: 'auto',
            minHeight: 86,
            resize: 'none',
            padding: '8px 10px',
          }}
        />
        <p style={helperStyle}>Opcional. Até 500 caracteres.</p>
      </div>

      <div style={footerStyle}>
        <div style={footerHintStyle}>
          {saveStatus === 'dirty' ? (
            <InlineStatus tone="warning" compact>
              Alterações não salvas
            </InlineStatus>
          ) : null}
          {saveStatus === 'saving' ? <InlineStatus compact>Salvando configurações...</InlineStatus> : null}
          {saveStatus === 'saved' ? (
            <InlineStatus tone="success" compact>
              Configurações salvas
            </InlineStatus>
          ) : null}
          {saveStatus === 'error' ? (
            <InlineStatus tone="error" compact role="alert">
              {updateMutation.error?.message ?? 'Não foi possível salvar as alterações'}
            </InlineStatus>
          ) : null}
          {saveStatus === 'idle' ? <span style={idleHintStyle}>Nenhuma alteração pendente</span> : null}
        </div>
        <Button
          variant={saveStatus === 'dirty' || saveStatus === 'error' ? 'accent' : 'default'}
          size="sm"
          onClick={handleSave}
          disabled={!canSave}
          leftIcon={saveStatus === 'saved' ? <Icon name="Check" size="sm" /> : undefined}
          style={compactButtonStyle}
        >
          {saveLabel}
        </Button>
      </div>

      <div style={harnessGitCardStyle}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>Harness Git-native</div>
            <p style={{ ...helperStyle, marginTop: 4 }}>
              Agentes, agências, skills e o histórico colaborativo são versionados via Git. Escolha onde o harness deste projeto é salvo: embutido em{' '}
              <code>.lilka/</code> na pasta do projeto, ou em um repositório de harness dedicado. Cada projeto tem exatamente um harness, e um repositório
              dedicado pertence a um único projeto. Metadados de providers e models podem ser compartilhados; API keys, valores de autenticação e arquivos
              privados continuam apenas nesta máquina.
            </p>
          </div>
          {harnessStatus.data ? (
            <InlineStatus tone={harnessStateCopy[harnessStatus.data.state].tone} compact>
              {harnessStateCopy[harnessStatus.data.state].label}
            </InlineStatus>
          ) : null}
        </div>

        <Toggle
          on={project.harnessSharingEnabled}
          disabled={setSharing.isPending}
          onChange={(enabled) => {
            if (enabled) setConfirmSharingEnable(true);
            else setSharing.mutate({ projectId, enabled: false });
          }}
          label="Compartilhar Harness deste projeto"
          helpText="Sim mantém recursos portáveis em Git; Não impede novas projeções e preserva os arquivos que já existem."
          ariaLabel="Compartilhar Harness deste projeto"
        />

        {confirmSharingEnable ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, border: '1px solid var(--lk-border)', borderRadius: 8 }}>
            <strong style={{ fontSize: 12.5 }}>Confirmar compartilhamento?</strong>
            <p style={helperStyle}>
              O Lilka criará ou adotará o Harness em <code>{harnessStatus.data?.harnessPath}</code>. O snapshot inclui agentes, agências, skills, comandos,
              tools, MCPs, plugins, conversas, tasks e traces. Memórias, credenciais, secrets, approvals, entitlements, caches e <code>.runtime</code>{' '}
              permanecem locais. Nenhum commit ou push será executado.
            </p>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button size="sm" variant="accent" onClick={() => setSharing.mutate({ projectId, enabled: true })} disabled={setSharing.isPending}>
                Sim, compartilhar
              </Button>
              <Button size="sm" variant="default" onClick={() => setConfirmSharingEnable(false)} disabled={setSharing.isPending}>
                Não, cancelar
              </Button>
            </div>
          </div>
        ) : null}

        {preservedHarnessPath ? (
          <InlineStatus tone="warning" compact>
            O compartilhamento foi desativado. O Harness permanece preservado em <code>{preservedHarnessPath}</code>; nenhum arquivo foi removido ou movido.
          </InlineStatus>
        ) : null}

        {setSharing.isError ? (
          <InlineStatus tone="error" compact role="alert">
            {setSharing.error?.message ?? 'Não foi possível alterar o compartilhamento do Harness.'}
          </InlineStatus>
        ) : null}

        <div style={fieldGroupStyle}>
          <label style={labelStyle} htmlFor={`${fieldPrefix}-harness-repo`}>
            Repositório de harness dedicado
          </label>
          <div style={folderRowStyle}>
            <input
              id={`${fieldPrefix}-harness-repo`}
              style={inputStyle}
              value={harnessRepoPath}
              placeholder="Vazio = harness embutido em .lilka/"
              onChange={(event) => setHarnessRepoPath(event.target.value)}
            />
            <Button size="sm" variant="default" style={compactButtonStyle} onClick={() => setHarnessRepoPickerOpen(true)}>
              Escolher…
            </Button>
          </div>
          <p style={helperStyle}>
            Aponte para um repositório Git separado para compartilhar o harness entre os repositórios de um workspace com vários Gits. Deixe vazio para usar o
            modelo embutido <code>.lilka/</code>.
          </p>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Button
              size="sm"
              variant="accent"
              style={compactButtonStyle}
              disabled={project.harnessSharingEnabled || setHarnessRepository.isPending || harnessRepoPath.trim() === (project?.harnessRepositoryPath ?? '')}
              onClick={() => setHarnessRepository.mutate({ projectId, repositoryPath: harnessRepoPath.trim() || null })}
            >
              {harnessRepoPath.trim() ? 'Vincular repositório' : 'Usar .lilka embutido'}
            </Button>
            {project?.harnessRepositoryPath ? (
              <Button
                size="sm"
                variant="default"
                style={compactButtonStyle}
                disabled={project.harnessSharingEnabled || setHarnessRepository.isPending}
                onClick={() => {
                  setHarnessRepoPath('');
                  setHarnessRepository.mutate({ projectId, repositoryPath: null });
                }}
              >
                Desvincular
              </Button>
            ) : null}
          </div>
          {setHarnessRepository.isError ? (
            <InlineStatus tone="error" compact role="alert">
              {setHarnessRepository.error?.message ?? 'Não foi possível vincular o repositório de harness'}
            </InlineStatus>
          ) : null}
          {orphanedHarnessPath ? (
            <InlineStatus tone="warning" compact>
              O harness anterior continua no disco em <code>{orphanedHarnessPath}</code> e não está mais vinculado a este projeto. Remova-o manualmente se não
              for mais necessário.
            </InlineStatus>
          ) : null}
        </div>

        {harnessStatus.data?.harnessPath ? (
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>
            {harnessStatus.data.harnessMode === 'dedicated' ? 'Raiz do Harness dedicado' : 'Harness embutido no projeto'}: {harnessStatus.data.harnessPath}
          </div>
        ) : null}
        {harnessStatus.data?.manifestVersion ? (
          <InlineStatus tone="info" compact>
            Manifesto v{harnessStatus.data.manifestVersion} ·{' '}
            {Object.values(harnessStatus.data.resourceCounts ?? {}).reduce((total, count) => total + count, 0)} recursos declarados.
          </InlineStatus>
        ) : null}

        {project?.harnessRepositoryPath && harnessStatus.data && !harnessStatus.data.configured ? (
          <InlineStatus tone="info" compact>
            O repositório dedicado ainda não contém um harness. Clique em “Ativar harness no Git” para inicializá-lo neste local.
          </InlineStatus>
        ) : null}

        {harnessStatus.data?.provenanceMismatch ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <InlineStatus tone="warning" compact>
              Este harness foi originado por outro projeto: {harnessStatus.data.originReview?.name} ({harnessStatus.data.originReview?.originId}). Confirme esta
              origem para importar neste projeto. Os recursos executáveis continuam exigindo aprovação individual.
            </InlineStatus>
            <Button
              size="sm"
              variant="default"
              disabled={!project.harnessSharingEnabled || decideTrust.isPending || !harnessStatus.data.originReview?.digest}
              onClick={() => {
                const review = harnessStatus.data?.originReview;
                if (review)
                  decideTrust.mutate({
                    projectId,
                    path: 'manifest.yaml',
                    digest: review.digest,
                    decision: 'trusted',
                    reason: `Origem ${review.originId} confirmada explicitamente na revisão do Harness`,
                  });
              }}
            >
              Confirmar origem e revisar recursos
            </Button>
          </div>
        ) : null}
        {harnessStatus.data?.originReview?.trusted ? (
          <InlineStatus tone="info" compact>
            Origem confirmada para este projeto. Revise os recursos e use “Validar e reconciliar” para importar.
          </InlineStatus>
        ) : null}

        {(harnessStatus.data?.changedPaths.length ?? 0) > 0 ? (
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-2)' }}>
            {harnessStatus.data?.changedPaths.length} arquivo(s) alterado(s), sem commit ou push automático.
          </div>
        ) : null}

        {(harnessStatus.data?.reconciliation?.pendingReview.length ?? 0) > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <InlineStatus tone="warning" compact>
              {harnessStatus.data?.reconciliation?.pendingReview.length} recurso(s) executável(is) precisam de revisão.
            </InlineStatus>
            {harnessStatus.data?.reconciliation?.pendingReview.map((item) => {
              const digest = item.reason.match(/sha256:([a-f0-9]{64})/)?.[1];
              return (
                <div key={item.path} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 11.5 }}>
                  <span style={{ overflowWrap: 'anywhere' }}>{item.path}</span>
                  <span style={{ display: 'flex', gap: 6 }}>
                    <Button
                      size="sm"
                      variant="default"
                      disabled={!digest || decideTrust.isPending}
                      onClick={() =>
                        digest && decideTrust.mutate({ projectId, path: item.path, digest, decision: 'rejected', reason: 'Rejected in harness review' })
                      }
                    >
                      Rejeitar
                    </Button>
                    <Button
                      size="sm"
                      variant="accent"
                      disabled={!digest || decideTrust.isPending}
                      onClick={() =>
                        digest && decideTrust.mutate({ projectId, path: item.path, digest, decision: 'trusted', reason: 'Approved in harness review' })
                      }
                    >
                      Confiar neste digest
                    </Button>
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}

        {requiredAcps.length > 0 ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <strong>Backends ACP locais</strong>
            <InlineStatus compact>
              Escolha o ACP deste dispositivo para cada requisito importado. Comandos e credenciais da origem não são transferidos; a escolha será preservada
              nas próximas importações.
            </InlineStatus>
            {requiredAcps.map((item) => (
              <label key={item.ref} style={fieldGroupStyle}>
                <span style={labelStyle}>ACP local para {item.name}</span>
                <select
                  style={inputStyle}
                  value={acpBindings[item.ref] ?? item.localId ?? ''}
                  onChange={(event) => setAcpBindings((current) => ({ ...current, [item.ref]: event.target.value }))}
                >
                  <option value="">Selecione um ACP local</option>
                  {availableLocalAcps.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {localAcps.error ? (
              <InlineStatus tone="error" role="alert">
                {localAcps.error.message}
              </InlineStatus>
            ) : null}
            <Button variant="ghost" size="sm" onClick={() => navigate(consoleSectionPath('acp'))}>
              Configurar ACPs locais
            </Button>
          </div>
        ) : null}

        {harnessStatus.data?.error || reconcileHarness.error || decideTrust.error ? (
          <InlineStatus tone="error" compact role="alert">
            {harnessStatus.data?.error ?? reconcileHarness.error?.message ?? decideTrust.error?.message}
          </InlineStatus>
        ) : null}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {harnessStatus.data?.configured ? (
            <Button
              variant="default"
              size="sm"
              disabled={!project.harnessSharingEnabled || reconcileHarness.isPending || hasUnboundAcp}
              onClick={() => reconcileHarness.mutate({ projectId, ...(Object.keys(acpBindings).length ? { acpBindings } : {}) })}
            >
              {reconcileHarness.isPending ? 'Validando…' : 'Validar e reconciliar'}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Danger zone */}
      {project.workspaceKind === 'home' ? (
        <div style={dangerSeparatorStyle}>
          <InlineStatus tone="info" compact>
            O projeto Default/Home é protegido. Ele pode ser renomeado e configurado, mas não excluído.
          </InlineStatus>
        </div>
      ) : (
        <div style={dangerSeparatorStyle}>
          <div style={dangerCardStyle}>
            <div style={dangerRowStyle}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>Excluir projeto</div>
                <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
                  Recursos vinculados bloqueiam a exclusão. Remova-os pelos seus próprios fluxos primeiro.
                </div>
              </div>
              <Button
                variant="default"
                size="sm"
                onClick={() => setConfirmDeleteOpen(true)}
                style={{ ...compactButtonStyle, color: '#fff', background: 'var(--lk-err)', borderColor: 'var(--lk-err)' }}
              >
                Excluir projeto
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDeleteOpen}
        title="Excluir projeto"
        message={`Tem certeza que deseja excluir "${project.name}"? Recursos ainda vinculados bloqueiam esta ação e serão informados. Sem dependências, conversas serão preservadas sem vínculo e comandos e configurações locais serão removidos. A pasta do projeto e seu Harness no disco serão preservados.`}
        confirmLabel="Excluir"
        cancelLabel="Cancelar"
        variant="danger"
        isPending={deleteMutation.isPending}
        errorMessage={deleteMutation.error?.message ?? null}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </>
  );
}
