import { trpc } from '@/client/lilka/service';

export const useSkillsData = (selectedSkillId?: string) => {
  const { data: skill, isLoading } = trpc.skillRouter.querySkillById.useQuery(
    selectedSkillId || '',
    { enabled: !!selectedSkillId },
  );
  const { data: skillGroups } = trpc.skillGroupRouter.querySkillGroups.useQuery();
  const utils = trpc.useUtils();

  const updateSkill = trpc.skillRouter.updateSkill.useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkills.invalidate();
      utils.skillRouter.querySkillById.invalidate();
    },
  });

  const deleteSkillFile = trpc.skillRouter.deleteSkillFile.useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkills.invalidate();
      utils.skillRouter.querySkillById.invalidate();
    },
  });

  const installSkill = trpc.skillRouter.installSkill.useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkills.invalidate();
    },
  });

  return {
    skill,
    skillGroups: skillGroups ?? [],
    isLoading,
    updateSkill,
    deleteSkillFile,
    installSkill,
    utils,
  };
};
