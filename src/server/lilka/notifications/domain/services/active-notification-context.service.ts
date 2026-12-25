import { Injectable } from '@nestjs/common';

export interface ActiveNotificationContext {
  projectId: string | null;
  conversationId: string | null;
  focused: boolean;
}

/**
 * Tracks which project and conversation the user is currently viewing in the UI
 * so finished agent turns do not create unread alerts for an already-open thread.
 */
@Injectable()
export class ActiveNotificationContextService {
  private current: ActiveNotificationContext = {
    projectId: null,
    conversationId: null,
    focused: false,
  };

  update(next: ActiveNotificationContext): void {
    this.current = {
      projectId: next.projectId ?? null,
      conversationId: next.conversationId ?? null,
      focused: Boolean(next.focused),
    };
  }

  get(): ActiveNotificationContext {
    return this.current;
  }

  isViewingConversation(conversationId: string): boolean {
    return this.current.focused && this.current.conversationId === conversationId;
  }
}
