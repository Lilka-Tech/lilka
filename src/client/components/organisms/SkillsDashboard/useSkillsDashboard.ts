import { useCallback, useState } from 'react';
import { trpc } from '../../../service';
import { useToast } from '../../molecules/Toast/Toast';

interface OnlineSkill {
  name: string;
  description?: string;
  repo: string;
}

interface CreateSkillForm {
  name: string;
  description: string;
  promptTemplate: string;
}

export const useSkillsDashboard = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<OnlineSkill[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [installing, setInstalling] = useState<string | null>(null);

  const utils = trpc.useUtils();
  const { toast, showError, hideToast } = useToast();
  const { data: skills, isLoading } = trpc.skillRouter.querySkills.useQuery();

  const findOnline = (trpc.skillRouter.findOnlineSkills as any).useMutation({
    onSuccess: (data: any) => {
      setSearchResults(data);
      setSearching(false);
    },
    onError: (err: any) => {
      setSearchError(err.message || 'Erro desconhecido');
    },
  });

  const installSkill = (trpc.skillRouter.installSkill as any).useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkills.invalidate();
      setInstalling(null);
    },
    onError: (err: any) => {
      showError(`Erro ao instalar: ${err.message || 'Erro desconhecido'}`);
      setInstalling(null);
    },
  });

  const createSkill = (trpc.skillRouter.createSkill as any).useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkills.invalidate();
    },
    onError: (err: any) => {
      showError(`Erro ao criar skill: ${err.message || 'Erro desconhecido'}`);
    },
  });

  const deleteSkillFile = (trpc.skillRouter.deleteSkillFile as any).useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkills.invalidate();
    },
    onError: (err: any) => {
      showError(`Erro ao excluir skill: ${err.message || 'Erro desconhecido'}`);
    },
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
    (form: CreateSkillForm) => {
      createSkill.mutate({
        name: form.name,
        description: form.description,
        promptTemplate: form.promptTemplate,
      });
    },
    [createSkill],
  );

  const handleDelete = useCallback(
    (id: string, name: string) => {
      if (
        confirm(`Excluir skill "${name}"?\nIsso também removerá o arquivo de ~/.agents/skills.`)
      ) {
        deleteSkillFile.mutate({ id });
      }
    },
    [deleteSkillFile],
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
    isCreatePending: createSkill.isPending,
  };
};
