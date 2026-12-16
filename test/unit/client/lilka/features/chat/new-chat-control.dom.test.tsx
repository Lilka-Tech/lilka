import { afterEach, describe, expect, it } from 'bun:test';
import { setUiLanguage, UI_LANGUAGE } from '@/client/lilka/i18n';
import { renderWithProviders, useClientDom } from '../../../../../harnesses/client-dom.harness';

describe('NewConversationButton', () => {
  useClientDom();

  const previousLanguage = UI_LANGUAGE;
  afterEach(() => {
    setUiLanguage(previousLanguage);
  });

  it('renders a single icon-only new thread button and supports rail mode without worktree controls', async () => {
    setUiLanguage('en');
    const { NewConversationButton } = await import('@/client/lilka/features/chat/components/ChatSidebar/ChatSidebar');

    let normalCalls = 0;
    const view = await renderWithProviders(<NewConversationButton onCurrent={() => normalCalls++} rail={false} />);

    const getButton = () => view.container.querySelector<HTMLButtonElement>('button[aria-label="New thread"]')!;
    expect(view.container.querySelectorAll('.lk-new-chat-control button')).toHaveLength(1);
    expect(view.container.querySelector('.lk-new-chat-control__worktree')).toBeNull();
    expect(getButton()).not.toBeNull();
    expect(getButton().textContent).toBe('');
    expect(getButton().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(view.container.querySelector('.lk-new-chat-control')?.getAttribute('data-rail')).toBeNull();

    await view.click(getButton());
    expect(normalCalls).toBe(1);

    await view.rerender(<NewConversationButton onCurrent={() => normalCalls++} rail />);
    expect(view.container.querySelector('.lk-new-chat-control')?.getAttribute('data-rail')).toBe('true');
    expect(view.container.querySelector('fieldset')?.getAttribute('data-rail')).toBe('true');
  });
});
