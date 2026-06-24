import { trpc } from '@/client/lilka/service';

export function useKnowledge() {
  const queryUtils = trpc.useUtils();

  const knowledgeBases = trpc.knowledgeRouter.queryKnowledgeBases.useQuery();
  const createKnowledgeBase = trpc.knowledgeRouter.createKnowledgeBase.useMutation({
    onSuccess: () => {
      queryUtils.knowledgeRouter.queryKnowledgeBases.invalidate();
    },
  });

  return {
    knowledgeBases,
    createKnowledgeBase,
  };
}

export function useKnowledgeBaseDetail(id: string) {
  const queryUtils = trpc.useUtils();

  const knowledgeBase = trpc.knowledgeRouter.queryKnowledgeBaseById.useQuery({ id });
  const documents = trpc.knowledgeRouter.queryDocuments.useQuery({ knowledgeBaseId: id });

  const addDocument = trpc.knowledgeRouter.addDocument.useMutation({
    onSuccess: () => {
      queryUtils.knowledgeRouter.queryDocuments.invalidate({ knowledgeBaseId: id });
    },
  });

  return {
    knowledgeBase,
    documents,
    addDocument,
  };
}
