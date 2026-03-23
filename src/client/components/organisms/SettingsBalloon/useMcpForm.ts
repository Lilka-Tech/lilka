import { useCallback, useState } from 'react';
import { trpc } from '../../../service';
import { useToast } from '../../molecules/Toast/Toast';

interface McpFormState {
  name: string;
  transport: 'sse' | 'stdio';
  command: string;
  args: string;
  url: string;
  envData: string;
  jsonRaw: string;
}

const defaultFormState: McpFormState = {
  name: '',
  transport: 'stdio',
  command: '',
  args: '',
  url: '',
  envData: '',
  jsonRaw: '',
};

interface McpListItem {
  id: string;
  name: string;
  transport?: string | null;
  command?: string | string[] | null;
  args?: string | string[] | null;
  url?: string | null;
  envData?: Record<string, string> | null;
}

type McpInput = {
  id?: string;
  name: string;
  transport: 'sse' | 'stdio';
  command?: string;
  args?: string[];
  url?: string;
  envData?: Record<string, string>;
};

export const useMcpForm = () => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [useJsonMode, setUseJsonMode] = useState(false);
  const [formState, setFormState] = useState<McpFormState>(defaultFormState);
  const [jsonError, setJsonError] = useState('');

  const utils = trpc.useUtils();
  const { showError } = useToast();

  const { data: mcps, isLoading: mcpsLoading } = trpc.mcpRouter.queryMcps.useQuery(undefined, {
    enabled: true,
  });

  const createMcp = trpc.mcpRouter.createMcp.useMutation({
    onSuccess: () => {
      utils.mcpRouter.queryMcps.invalidate();
      resetForm();
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : 'Erro desconhecido';
      showError(`Erro ao criar MCP: ${message}`);
    },
  });

  const updateMcp = trpc.mcpRouter.updateMcp.useMutation({
    onSuccess: () => {
      utils.mcpRouter.queryMcps.invalidate();
      resetForm();
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : 'Erro desconhecido';
      showError(`Erro ao atualizar MCP: ${message}`);
    },
  });

  const deleteMcp = trpc.mcpRouter.deleteMcp.useMutation({
    onSuccess: () => {
      utils.mcpRouter.queryMcps.invalidate();
      resetForm();
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : 'Erro desconhecido';
      showError(`Erro ao excluir MCP: ${message}`);
    },
  });

  const resetForm = useCallback(() => {
    setEditingId(null);
    setFormState(defaultFormState);
    setUseJsonMode(false);
    setJsonError('');
  }, []);

  const handleEdit = useCallback((mcp: McpListItem) => {
    setEditingId(mcp.id);
    setFormState({
      name: mcp.name || '',
      transport: (mcp.transport as 'sse' | 'stdio') || 'stdio',
      command: Array.isArray(mcp.command) ? mcp.command.join(' ') : mcp.command || '',
      args: Array.isArray(mcp.args) ? mcp.args.join(' ') : mcp.args || '',
      url: mcp.url || '',
      envData: mcp.envData ? JSON.stringify(mcp.envData, null, 2) : '',
      jsonRaw: '',
    });
    setUseJsonMode(false);
    setJsonError('');
  }, []);

  const handleFormChange = useCallback((changes: Partial<McpFormState>) => {
    setFormState((prev) => ({ ...prev, ...changes }));
  }, []);

  const buildMcpInput = useCallback((): McpInput | null => {
    if (useJsonMode) {
      try {
        const parsed = JSON.parse(formState.jsonRaw);
        setJsonError('');
        return parsed as McpInput;
      } catch {
        setJsonError('JSON inválido');
        return null;
      }
    }
    const input: McpInput = {
      name: formState.name,
      transport: formState.transport,
    };
    if (formState.transport === 'sse') {
      input.url = formState.url;
    } else {
      if (formState.command) input.command = formState.command;
      if (formState.args) input.args = formState.args.split(' ').filter(Boolean);
      if (formState.envData) {
        try {
          input.envData = JSON.parse(formState.envData);
        } catch {
          input.envData = {};
        }
      }
    }
    return input;
  }, [useJsonMode, formState]);

  const handleSave = useCallback(() => {
    const input = buildMcpInput();
    if (!input) return;
    if (editingId) {
      updateMcp.mutate({ id: editingId, ...input });
    } else {
      const { id: _id, ...createInput } = input;
      createMcp.mutate(createInput);
    }
  }, [editingId, buildMcpInput, updateMcp, createMcp]);

  const handleDelete = useCallback(
    (id: string, name: string) => {
      if (confirm(`Excluir MCP "${name}"?`)) {
        deleteMcp.mutate({ id });
      }
    },
    [deleteMcp],
  );

  return {
    mcps,
    mcpsLoading,
    editingId,
    useJsonMode,
    formState,
    jsonError,
    isPending: createMcp.isPending || updateMcp.isPending,
    handleEdit,
    handleFormChange,
    handleSave,
    handleDelete,
    handleJsonModeToggle: () => setUseJsonMode((prev) => !prev),
    resetForm,
  };
};
