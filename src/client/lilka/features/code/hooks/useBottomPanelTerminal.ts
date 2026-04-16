import { trpc } from '@/client/lilka/service';

export const useBottomPanelTerminal = () => {
  const createSessionMutation = trpc.terminalRouter.createSession.useMutation();
  const destroySessionMutation = trpc.terminalRouter.destroySession.useMutation();

  return { createSessionMutation, destroySessionMutation };
};
