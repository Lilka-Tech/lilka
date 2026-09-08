import { createContext } from 'react';
import type { ConversationProgress } from '@/client/lilka/utils/conversation-progress';

export const ConversationProgressContext = createContext<ConversationProgress | undefined>(undefined);
