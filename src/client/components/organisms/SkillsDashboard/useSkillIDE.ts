import { useCallback, useRef, useState } from 'react';
import { trpc } from '../../../service';
import { useToast } from '../../molecules/Toast/Toast';
import type { OpenTab, SkillFile } from './types';

export const useSkillIDE = (skillId: string) => {
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [localContents, setLocalContents] = useState<Record<string, string>>({});
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const { toast, showError, showSuccess, hideToast } = useToast();
  const utils = trpc.useUtils();

  const { data: files = [], isLoading } = trpc.skillRouter.querySkillFiles.useQuery(skillId);

  const updateFileMutation = trpc.skillRouter.updateSkillFile.useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkillFiles.invalidate(skillId);
      utils.skillRouter.querySkillById.invalidate(skillId);
    },
    onError: (err) => showError(`Erro ao salvar: ${err.message}`),
  });

  const createFileMutation = trpc.skillRouter.createSkillFile.useMutation({
    onSuccess: (newFile) => {
      utils.skillRouter.querySkillFiles.invalidate(skillId);
      openFile({ id: newFile.id, path: newFile.path, content: newFile.content });
      showSuccess('Arquivo criado');
    },
    onError: (err) => showError(`Erro ao criar arquivo: ${err.message}`),
  });

  const deleteFileMutation = trpc.skillRouter.deleteSkillFileById.useMutation({
    onSuccess: () => {
      utils.skillRouter.querySkillFiles.invalidate(skillId);
      utils.skillRouter.querySkillById.invalidate(skillId);
      showSuccess('Arquivo excluído');
    },
    onError: (err) => showError(`Erro ao excluir: ${err.message}`),
  });

  const openFile = useCallback((file: SkillFile) => {
    setOpenTabs((prev) => {
      const exists = prev.find((t) => t.fileId === file.id);
      if (exists) return prev;
      return [...prev, { fileId: file.id, path: file.path, isDirty: false }];
    });
    setActiveTabId(file.id);
    setLocalContents((prev) => ({
      ...prev,
      [file.id]: prev[file.id] ?? file.content,
    }));
  }, []);

  const closeTab = useCallback((fileId: string) => {
    setOpenTabs((prev) => {
      const filtered = prev.filter((t) => t.fileId !== fileId);
      return filtered;
    });
    setActiveTabId((prev) => {
      if (prev === fileId) {
        const remaining = openTabs.filter((t) => t.fileId !== fileId);
        return remaining.length > 0 ? remaining[remaining.length - 1].fileId : null;
      }
      return prev;
    });
    // Clean up save timer
    if (saveTimers.current[fileId]) {
      clearTimeout(saveTimers.current[fileId]);
      delete saveTimers.current[fileId];
    }
    setLocalContents((prev) => {
      const next = { ...prev };
      delete next[fileId];
      return next;
    });
  }, [openTabs]);

  const updateContent = useCallback((fileId: string, content: string) => {
    setLocalContents((prev) => ({ ...prev, [fileId]: content }));
    setOpenTabs((prev) =>
      prev.map((t) => (t.fileId === fileId ? { ...t, isDirty: true } : t)),
    );

    // Debounced auto-save
    if (saveTimers.current[fileId]) {
      clearTimeout(saveTimers.current[fileId]);
    }
    saveTimers.current[fileId] = setTimeout(() => {
      updateFileMutation.mutate({ id: fileId, content });
      setOpenTabs((prev) =>
        prev.map((t) => (t.fileId === fileId ? { ...t, isDirty: false } : t)),
      );
    }, 800);
  }, [updateFileMutation]);

  const createFile = useCallback((path: string) => {
    createFileMutation.mutate({ skillId, path, content: '' });
  }, [skillId, createFileMutation]);

  const deleteFile = useCallback((fileId: string) => {
    closeTab(fileId);
    deleteFileMutation.mutate(fileId);
  }, [closeTab, deleteFileMutation]);

  return {
    files,
    isLoading,
    openTabs,
    activeTabId,
    localContents,
    toast,
    hideToast,
    openFile,
    closeTab,
    setActiveTabId,
    updateContent,
    createFile,
    deleteFile,
  };
};
