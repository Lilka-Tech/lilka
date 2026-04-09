import { useCallback, useState } from 'react';
import { useToast } from '@/client/lilka/components/molecules/Toast';
import { trpc } from '@/client/lilka/service';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import type { CreateSkillForm, OnlineSkill } from './types';

export const useSkillsDashboard = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<OnlineSkill[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [installing, setInstalling] = useState<string | null>(null);

  const { setActivePanel, setSelectedSkillId } = useWorkspace();
  const utils = trpc.useUtils();
  const { toast, showError, showSuccess, hideToast } = useToast();
  const { data: skills, isLoading } = trpc.skillRouter.querySkills.useQuery();
  const { data: skillGroups, isLoading: isGroupsLoading } =
    trpc.skillGroupRouter.querySkillGroups.useQuery();

  // TODO: Remove cast after regenerating tRPC types (findOnlineSkills changed from @Query to @Mutation)
  const findOnline = (trpc.skillRouter.findOnlineSkills as any).useMutation({
    onSuccess: (data: OnlineSkill[]) => {
      setSearchResults(data);
      setSearching(false);
    },
    onError: (err: Error) => {
      setSearchError(err.message || 'Erro ao buscar skills online. Verifique sua conexão.');
      setSearching(false);
    },
  });

  const installSkill = trpc.skillRouter.installSkill.useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkills.invalidate();
      setInstalling(null);
      showSuccess('Skill instalada com sucesso!');
    },
    onError: (err) => {
      showError(`Erro ao instalar: ${err.message || 'Erro desconhecido'}`);
      setInstalling(null);
    },
  });

  const createSkill = trpc.skillRouter.createSkill.useMutation({
    onSuccess: (data) => {
      utils.skillRouter.querySkills.invalidate();
      utils.skillGroupRouter.querySkillGroups.invalidate();
      showSuccess('Skill criada com sucesso!');
      if (data?.id) {
        setSelectedSkillId(data.id);
        setActivePanel('SKILL_DETAIL');
      }
    },
    onError: (err) => {
      showError(`Erro ao criar skill: ${err.message || 'Erro desconhecido'}`);
    },
  });

  const deleteSkillFile = trpc.skillRouter.deleteSkillFile.useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkills.invalidate();
      showSuccess('Skill excluída.');
    },
    onError: (err) => {
      showError(`Erro ao excluir skill: ${err.message || 'Erro desconhecido'}`);
    },
  });

  const createSkillGroup = trpc.skillGroupRouter.createSkillGroup.useMutation({
    onSuccess: () => {
      utils.skillGroupRouter.querySkillGroups.invalidate();
      showSuccess('Grupo criado!');
    },
    onError: (err) => showError(`Erro ao criar grupo: ${err.message}`),
  });

  const updateSkillGroup = trpc.skillGroupRouter.updateSkillGroup.useMutation({
    onSuccess: () => {
      utils.skillGroupRouter.querySkillGroups.invalidate();
      showSuccess('Grupo atualizado!');
    },
    onError: (err) => showError(`Erro ao atualizar grupo: ${err.message}`),
  });

  const deleteSkillGroup = trpc.skillGroupRouter.deleteSkillGroup.useMutation({
    onSuccess: () => {
      utils.skillGroupRouter.querySkillGroups.invalidate();
      utils.skillRouter.querySkills.invalidate();
      showSuccess('Grupo excluído!');
    },
    onError: (err) => showError(`Erro ao excluir grupo: ${err.message}`),
  });

  const updateSkillMutation = trpc.skillRouter.updateSkill.useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkills.invalidate();
      utils.skillGroupRouter.querySkillGroups.invalidate();
    },
    onError: (err) => showError(`Erro ao atualizar skill: ${err.message}`),
  });

  const handleSearch = useCallback(() => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    setSearchError('');
    setSearchResults([]);
    findOnline.mutate({ query: searchQuery });
  }, [searchQuery, findOnline]);

  const handleInstall = useCallback(
    (skill: OnlineSkill) => {
      setInstalling(skill.repo);
      installSkill.mutate({ repo: skill.repo });
    },
    [installSkill],
  );

  const handleCreate = useCallback(
    (form: CreateSkillForm & { groupId?: string }) => {
      createSkill.mutate({
        name: form.name,
        description: form.description,
        groupId: form.groupId,
      });
    },
    [createSkill],
  );

  const handleDelete = useCallback(
    (id: string, _name: string) => {
      deleteSkillFile.mutate({ id });
    },
    [deleteSkillFile],
  );

  const handleView = useCallback(
    (id: string) => {
      setSelectedSkillId(id);
      setActivePanel('SKILL_DETAIL');
    },
    [setSelectedSkillId, setActivePanel],
  );

  const handleCreateGroup = useCallback(
    (name: string) => {
      createSkillGroup.mutate({ name });
    },
    [createSkillGroup],
  );

  const handleUpdateGroup = useCallback(
    (id: string, data: { name?: string; description?: string }) => {
      updateSkillGroup.mutate({ id, ...data });
    },
    [updateSkillGroup],
  );

  const handleDeleteGroup = useCallback(
    (id: string) => {
      deleteSkillGroup.mutate(id);
    },
    [deleteSkillGroup],
  );

  const handleMoveSkillToGroup = useCallback(
    (skillId: string, groupId: string | null) => {
      updateSkillMutation.mutate({ id: skillId, groupId });
    },
    [updateSkillMutation],
  );

  return {
    skills,
    isLoading,
    searchQuery,
    searchResults,
    searching,
    searchError,
    installing,
    toast,
    hideToast,
    setSearchQuery,
    handleSearch,
    handleInstall,
    handleCreate,
    handleDelete,
    handleView,
    isCreatePending: createSkill.isPending,
    skillGroups,
    isGroupsLoading,
    handleCreateGroup,
    handleUpdateGroup,
    handleDeleteGroup,
    handleMoveSkillToGroup,
  };
};
