import { type CSSProperties, useMemo, useState } from 'react';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { CodePage } from '@/client/lilka/features/code/CodePage';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../contexts/ActiveProjectContext';

// --- Types ---

type CoworkCategory = 'sessions' | 'tasks' | 'executions' | 'files' | 'changes' | 'history';

// --- Constants ---

const COWORK_CATEGORIES: ContextNavItem[] = [
  { id: 'sessions', label: 'Sessões', icon: 'Chat' },
  { id: 'tasks', label: 'Tasks', icon: 'Check' },
  { id: 'executions', label: 'Execuções', icon: 'Play' },
  { id: 'files', label: 'Arquivos', icon: 'File' },
  { id: 'changes', label: 'Mudanças', icon: 'Git' },
  { id: 'history', label: 'Histórico', icon: 'Clock' },
];

// --- Styles ---

/** The code surface must consume all remaining space. */
const codeSurfaceStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
};

/** Custom responsive CSS that preserves ContextNav collapse but does NOT hide the code sidebar. */
const RESPONSIVE_CSS = `
@media (max-width: 1200px) {
  [data-context-nav] { width: 52px !important; min-width: 52px !important; }
  [data-context-nav] [data-label] { display: none; }
  [data-context-nav] [data-count] { display: none; }
}
@media (max-width: 900px) {
  [data-resource-explorer] { display: none; }
}
`;

// --- Component ---

export function ProjectCodePage() {
  const { scope } = useActiveProject();
  const [category, setCategory] = useState<CoworkCategory>('sessions');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  if (!scope) return null;

  return (
    <WorkspaceShell responsiveCss={RESPONSIVE_CSS}>
      <ContextNav
        items={COWORK_CATEGORIES}
        activeId={category}
        onSelect={(id) => {
          setCategory(id as CoworkCategory);
          setSelectedItemId(null);
        }}
        ariaLabel="Navegação do Cowork"
      />
      <CoworkExplorer category={category} projectId={scope.projectId} selectedItemId={selectedItemId} onSelectItem={setSelectedItemId} />
      <div style={codeSurfaceStyle}>
        <CodePage projectScope={scope} />
      </div>
    </WorkspaceShell>
  );
}

// --- Explorer (Column 2) ---

interface CoworkExplorerProps {
  category: CoworkCategory;
  projectId: string;
  selectedItemId: string | null;
  onSelectItem: (id: string | null) => void;
}

function CoworkExplorer({ category, projectId, selectedItemId, onSelectItem }: CoworkExplorerProps) {
  switch (category) {
    case 'sessions':
      return <SessionsExplorer projectId={projectId} selectedId={selectedItemId} onSelect={onSelectItem} />;
    case 'tasks':
      return <TasksExplorer selectedId={selectedItemId} onSelect={onSelectItem} />;
    case 'executions':
      return <ExecutionsExplorer selectedId={selectedItemId} onSelect={onSelectItem} />;
    case 'files':
      return <FilesExplorer />;
    case 'changes':
      return <ChangesExplorer />;
    case 'history':
      return <HistoryExplorer />;
  }
}

// --- Sessions Explorer ---

function SessionsExplorer({ projectId, selectedId, onSelect }: { projectId: string; selectedId: string | null; onSelect: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const conversationsQuery = trpc.conversationRouter.queryConversations.useQuery({ projectId });

  const conversations = useMemo(() => {
    const raw = conversationsQuery.data ?? [];
    if (!search.trim()) return raw;
    const term = search.toLowerCase();
    return raw.filter((c) => (c.title ?? '').toLowerCase().includes(term));
  }, [conversationsQuery.data, search]);

  if (conversationsQuery.isLoading) {
    return (
      <ResourceExplorer title="Sessões" icon="Chat" count={0} searchPlaceholder="Buscar sessões...">
        <div style={{ padding: 20, textAlign: 'center' }}>
          <InlineStatus icon="Refresh" compact>
            Carregando...
          </InlineStatus>
        </div>
      </ResourceExplorer>
    );
  }

  return (
    <ResourceExplorer title="Sessões" icon="Chat" count={conversations.length} search={search} onSearchChange={setSearch} searchPlaceholder="Buscar sessões...">
      {conversations.map((conv) => (
        <ResourceListItem
          key={conv.id}
          id={conv.id}
          name={conv.title ?? 'Sem título'}
          description={conv.targetName ?? undefined}
          isActive={conv.id === selectedId}
          onSelect={onSelect}
          badges={[conv.surface].filter(Boolean)}
        />
      ))}
      {conversations.length === 0 && (
        <EmptyState
          icon="Chat"
          title={search ? 'Nenhum resultado' : 'Nenhuma sessão'}
          description={search ? 'Ajuste a busca.' : 'Inicie uma conversa no chat para ver sessões aqui.'}
          density="panel"
        />
      )}
    </ResourceExplorer>
  );
}

// --- Tasks Explorer ---

function TasksExplorer({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery();

  const tasks = useMemo(() => {
    const raw = tasksQuery.data ?? [];
    if (!search.trim()) return raw;
    const term = search.toLowerCase();
    return raw.filter((t) => (t.input ?? '').toLowerCase().includes(term) || t.type.toLowerCase().includes(term));
  }, [tasksQuery.data, search]);

  if (tasksQuery.isLoading) {
    return (
      <ResourceExplorer title="Tasks" icon="Check" count={0} searchPlaceholder="Buscar tasks...">
        <div style={{ padding: 20, textAlign: 'center' }}>
          <InlineStatus icon="Refresh" compact>
            Carregando...
          </InlineStatus>
        </div>
      </ResourceExplorer>
    );
  }

  const statusBadge = (status: string): string => {
    switch (status) {
      case 'pending':
        return 'Pendente';
      case 'running':
        return 'Executando';
      case 'completed':
        return 'Concluída';
      case 'failed':
        return 'Erro';
      case 'cancelled':
        return 'Cancelada';
      default:
        return status;
    }
  };

  return (
    <ResourceExplorer title="Tasks" icon="Check" count={tasks.length} search={search} onSearchChange={setSearch} searchPlaceholder="Buscar tasks...">
      {tasks.map((task) => (
        <ResourceListItem
          key={task.id}
          id={task.id}
          name={task.input ?? `Task ${task.type}`}
          description={task.type}
          isActive={task.id === selectedId}
          onSelect={onSelect}
          badges={[statusBadge(task.status)]}
        />
      ))}
      {tasks.length === 0 && (
        <EmptyState
          icon="Check"
          title={search ? 'Nenhum resultado' : 'Nenhuma task'}
          description={search ? 'Ajuste a busca.' : 'Tasks de agentes aparecerão aqui.'}
          density="panel"
        />
      )}
    </ResourceExplorer>
  );
}

// --- Executions Explorer ---

function ExecutionsExplorer({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery();

  const executions = useMemo(() => {
    const raw = (tasksQuery.data ?? []).filter((t) => t.status === 'running');
    if (!search.trim()) return raw;
    const term = search.toLowerCase();
    return raw.filter((t) => (t.input ?? '').toLowerCase().includes(term) || t.type.toLowerCase().includes(term));
  }, [tasksQuery.data, search]);

  if (tasksQuery.isLoading) {
    return (
      <ResourceExplorer title="Execuções" icon="Play" count={0} searchPlaceholder="Buscar execuções...">
        <div style={{ padding: 20, textAlign: 'center' }}>
          <InlineStatus icon="Refresh" compact>
            Carregando...
          </InlineStatus>
        </div>
      </ResourceExplorer>
    );
  }

  return (
    <ResourceExplorer
      title="Execuções"
      icon="Play"
      count={executions.length}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Buscar execuções..."
    >
      {executions.map((exec) => (
        <ResourceListItem
          key={exec.id}
          id={exec.id}
          name={exec.input ?? `Execução ${exec.type}`}
          description={exec.type}
          isActive={exec.id === selectedId}
          onSelect={onSelect}
          badges={['Executando']}
        />
      ))}
      {executions.length === 0 && (
        <EmptyState
          icon="Play"
          title={search ? 'Nenhum resultado' : 'Nenhuma execução ativa'}
          description={search ? 'Ajuste a busca.' : 'Execuções em andamento aparecerão aqui.'}
          density="panel"
        />
      )}
    </ResourceExplorer>
  );
}

// --- Files Explorer ---

function FilesExplorer() {
  return (
    <ResourceExplorer title="Arquivos" icon="File" searchPlaceholder="Buscar arquivos...">
      <EmptyState icon="File" title="Arquivos do workspace" description="Navegue pelos arquivos na árvore lateral do editor." density="panel" />
    </ResourceExplorer>
  );
}

// --- Changes Explorer ---

function ChangesExplorer() {
  return (
    <ResourceExplorer title="Mudanças" icon="Git" searchPlaceholder="Buscar mudanças...">
      <EmptyState icon="Git" title="Mudanças Git" description="Alterações do repositório aparecerão aqui." density="panel" />
    </ResourceExplorer>
  );
}

// --- History Explorer ---

function HistoryExplorer() {
  return (
    <ResourceExplorer title="Histórico" icon="Clock" searchPlaceholder="Buscar no histórico...">
      <EmptyState icon="Clock" title="Histórico de ações" description="Ações recentes no workspace aparecerão aqui." density="panel" />
    </ResourceExplorer>
  );
}
