import { useCallback, useMemo, useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';
import { KnowledgeLabCreateDialog } from './KnowledgeLabCreateDialog';
import { KnowledgeLabDetail } from './KnowledgeLabDetail';

// --- Categories (Column 1) ---

type KnowledgeCategory = 'labs' | 'sources' | 'collections' | 'imports' | 'settings';

const KNOWLEDGE_CATEGORIES: ContextNavItem[] = [
  { id: 'labs', label: 'Labs', icon: 'Sparkles' },
  { id: 'sources', label: 'Fontes', icon: 'File' },
  { id: 'collections', label: 'Coleções', icon: 'Layers' },
  { id: 'imports', label: 'Importações', icon: 'Download' },
  { id: 'settings', label: 'Configurações', icon: 'Settings' },
];

// --- Main Layout ---

export function KnowledgeLayout() {
  const [category, setCategory] = useState<KnowledgeCategory>('labs');
  const [selectedLabId, setSelectedLabId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const labsQuery = trpc.knowledgeLabsRouter.queryLabs.useQuery();
  const createMutation = trpc.knowledgeLabsRouter.createLab.useMutation({
    onSuccess: (lab) => {
      labsQuery.refetch();
      setSelectedLabId(lab.id);
      setShowCreate(false);
    },
  });

  const labs = useMemo(() => labsQuery.data ?? [], [labsQuery.data]);

  const handleCreate = useCallback(
    (name: string, description: string) => {
      createMutation.mutate({ name, description: description || null });
    },
    [createMutation],
  );

  const categoriesWithCounts = useMemo(
    () =>
      KNOWLEDGE_CATEGORIES.map((c) => ({
        ...c,
        count: c.id === 'labs' ? labs.length : undefined,
      })),
    [labs.length],
  );

  return (
    <WorkspaceShell>
      <ContextNav items={categoriesWithCounts} activeId={category} onSelect={(id) => setCategory(id as KnowledgeCategory)} ariaLabel="Categorias Knowledge" />

      {category === 'labs' && (
        <KnowledgeExplorer
          labs={labs}
          selectedLabId={selectedLabId}
          isLoading={labsQuery.isLoading}
          isError={labsQuery.isError}
          onSelect={(id) => {
            setSelectedLabId(id);
            setShowCreate(false);
          }}
          onCreate={() => {
            setSelectedLabId(null);
            setShowCreate(true);
          }}
        />
      )}

      {category === 'labs' && (
        <KnowledgeContentArea
          labs={labs}
          selectedLabId={selectedLabId}
          onDelete={() => {
            setSelectedLabId(null);
            labsQuery.refetch();
          }}
          onCreate={() => {
            setSelectedLabId(null);
            setShowCreate(true);
          }}
        />
      )}

      {category !== 'labs' && (
        <ContentShell
          breadcrumbs={['Console', 'Knowledge', KNOWLEDGE_CATEGORIES.find((c) => c.id === category)?.label ?? '']}
          title={KNOWLEDGE_CATEGORIES.find((c) => c.id === category)?.label ?? ''}
          description="Em breve."
          icon={KNOWLEDGE_CATEGORIES.find((c) => c.id === category)?.icon}
        >
          <EmptyState icon="Sparkles" title="Em desenvolvimento" description="Esta seção estará disponível em breve." density="fill" />
        </ContentShell>
      )}

      {showCreate && <KnowledgeLabCreateDialog onClose={() => setShowCreate(false)} onCreate={handleCreate} />}
    </WorkspaceShell>
  );
}

// --- Explorer (Column 2) ---

interface KnowledgeExplorerProps {
  labs: Array<{ id: string; name: string; sourceCount: number; artifactCount: number; status?: string; updatedAt?: string }>;
  selectedLabId: string | null;
  isLoading: boolean;
  isError: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

function KnowledgeExplorer({ labs, selectedLabId, isLoading, isError, onSelect, onCreate }: KnowledgeExplorerProps) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    if (!search.trim()) return labs;
    const term = search.toLowerCase();
    return labs.filter((lab) => lab.name.toLowerCase().includes(term));
  }, [labs, search]);

  return (
    <ResourceExplorer
      title="Knowledge Labs"
      icon="Sparkles"
      count={filtered.length}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Buscar labs..."
      onCreateClick={onCreate}
      createLabel="Novo Knowledge Lab"
    >
      {isLoading && <EmptyState icon="Refresh" title="Carregando..." description="Buscando Knowledge Labs..." density="panel" />}
      {isError && <EmptyState icon="X" title="Erro" description="Falha ao carregar Knowledge Labs." density="panel" tone="error" />}
      {!isLoading &&
        !isError &&
        filtered.map((lab) => (
          <ResourceListItem
            key={lab.id}
            id={lab.id}
            name={lab.name}
            description={`${lab.sourceCount} sources · ${lab.artifactCount} artifacts`}
            isActive={lab.id === selectedLabId}
            onSelect={onSelect}
            badges={[lab.status ?? 'active']}
          />
        ))}
      {!isLoading && !isError && filtered.length === 0 && (
        <EmptyState
          icon="Sparkles"
          title={search ? 'Nenhum resultado' : 'Nenhum lab'}
          description={search ? 'Ajuste a busca.' : 'Crie um Knowledge Lab para começar.'}
          density="panel"
        />
      )}
    </ResourceExplorer>
  );
}

// --- Content Area (Column 3) ---

interface KnowledgeContentAreaProps {
  labs: Array<{ id: string; name: string }>;
  selectedLabId: string | null;
  onDelete: () => void;
  onCreate: () => void;
}

function KnowledgeContentArea({ labs, selectedLabId, onDelete, onCreate }: KnowledgeContentAreaProps) {
  const selectedLab = useMemo(() => labs.find((l) => l.id === selectedLabId) ?? null, [labs, selectedLabId]);

  if (!selectedLab) {
    return (
      <ContentShell breadcrumbs={['Console', 'Knowledge']} title="Knowledge Labs" description="Gerencie seus laboratórios de conhecimento." icon="Sparkles">
        <EmptyState
          icon="Sparkles"
          title="Nenhum lab selecionado"
          description="Selecione um Knowledge Lab na lista ou crie um novo para começar."
          density="fill"
          actions={[{ label: 'Novo Knowledge Lab', variant: 'primary', onClick: onCreate }]}
        />
      </ContentShell>
    );
  }

  return (
    <ContentShell breadcrumbs={['Console', 'Knowledge', selectedLab.name]} title={selectedLab.name} icon="Sparkles" constrainWidth={false}>
      <KnowledgeLabDetail labId={selectedLab.id} onDelete={onDelete} />
    </ContentShell>
  );
}
