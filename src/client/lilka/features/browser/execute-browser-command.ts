import {
  emitBrowserAutomationLogAdd,
  emitBrowserAutomationLogUpdate,
} from '@/client/lilka/features/browser/browser-command-events';
import type { BrowserRuntime, BrowserWebview } from '@/client/lilka/features/browser/browser-runtime';
import { getBrowserRuntime } from '@/client/lilka/features/browser/browser-runtime';

export interface BrowserCommandPayload {
  url?: string;
  selector?: string;
  text?: string;
  direction?: string;
  tabId?: string;
  html?: string;
  title?: string;
  chatName?: string;
  message?: string;
  query?: string;
}

export interface BrowserCommand {
  id: string;
  type: string;
  payload?: BrowserCommandPayload;
}

export interface ReportCommandResultInput {
  commandId: string;
  success: boolean;
  data?: unknown;
  error?: string;
}

function jsValue(value: unknown): string {
  return JSON.stringify(value ?? '');
}

async function resolveWebview(
  runtime: BrowserRuntime,
  tabId: string,
  options?: { requireReady?: boolean; timeoutMs?: number },
): Promise<BrowserWebview> {
  const requireReady = options?.requireReady ?? true;
  const timeoutMs = options?.timeoutMs ?? 8000;

  if (requireReady) {
    const ready = await runtime.waitForWebviewReady(tabId, timeoutMs);
    if (!ready) {
      throw new Error(`Webview da guia ${tabId} não ficou pronto a tempo (${timeoutMs}ms)`);
    }
  }

  const webview = runtime.getWebview(tabId);
  if (!webview) {
    throw new Error(`Webview da guia ${tabId} não encontrado`);
  }

  return webview;
}

async function runOnActiveWebview(
  runtime: BrowserRuntime,
  fn: (webview: BrowserWebview) => Promise<unknown>,
): Promise<unknown> {
  const tabId = runtime.getActiveTabId();
  const webview = await resolveWebview(runtime, tabId);
  return fn(webview);
}

export async function executeBrowserCommand(
  command: BrowserCommand,
  reportResult: (input: ReportCommandResultInput) => Promise<void>,
): Promise<void> {
  const runtime = getBrowserRuntime();
  if (!runtime) {
    await reportResult({
      commandId: command.id,
      success: false,
      error: 'Página do navegador não está aberta. Abra /browser no Lilka Desktop.',
    });
    return;
  }

  if (!runtime.isAgentControlActive()) {
    await reportResult({
      commandId: command.id,
      success: false,
      error: 'Controle do agente está desativado na página do navegador.',
    });
    return;
  }

  const payload = command.payload ?? {};
  const logId = `${command.id}_${Date.now()}`;

  emitBrowserAutomationLogAdd({
    id: logId,
    type: command.type,
    selector: payload.selector,
    url: payload.url,
    text: payload.text,
    timestamp: new Date().toLocaleTimeString(),
    status: 'pending',
  });

  try {
    let resultData: unknown = null;

    if (command.type === 'browser_navigate') {
      const url = payload.url ?? 'https://google.com';
      const tabId = runtime.getActiveTabId();
      const webview = await resolveWebview(runtime, tabId);
      webview.src = url;
      resultData = { url };
    } else if (command.type === 'browser_list_tabs') {
      resultData = runtime.getTabs().map((t) => ({ id: t.id, title: t.title, url: t.url }));
    } else if (command.type === 'browser_new_tab') {
      const newId = `tab-${Date.now()}`;
      const url = payload.url || 'https://google.com';
      runtime.setTabs((current) => [...current, { id: newId, title: 'Nova Guia', url, loading: false }]);
      runtime.setActiveTabId(newId);

      const ready = await runtime.waitForWebviewReady(newId, 8000);
      if (!ready) {
        throw new Error('Nova guia não ficou pronta a tempo');
      }

      const webview = runtime.getWebview(newId);
      if (webview && webview.src !== url) {
        webview.src = url;
      }

      resultData = { tabId: newId, url };
    } else if (command.type === 'browser_close_tab') {
      const idToClose = payload.tabId ?? runtime.getActiveTabId();
      runtime.setTabs((current) => current.filter((t) => t.id !== idToClose));
      resultData = { success: true };
    } else if (command.type === 'browser_click') {
      const selector = payload.selector;
      resultData = await runOnActiveWebview(runtime, (webview) =>
        webview.executeJavaScript(`
          (() => {
            const selector = ${jsValue(selector)};
            const el = document.querySelector(selector);
            if (!el) throw new Error("Element not found: " + selector);
            el.click();
            return { clicked: true };
          })()
        `),
      );
    } else if (command.type === 'browser_type') {
      const selector = payload.selector;
      const text = payload.text;
      resultData = await runOnActiveWebview(runtime, (webview) =>
        webview.executeJavaScript(`
          (() => {
            const selector = ${jsValue(selector)};
            const text = ${jsValue(text)};
            const el = document.querySelector(selector);
            if (!el) throw new Error("Element not found: " + selector);
            el.focus();
            el.value = text;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return { typed: true };
          })()
        `),
      );
    } else if (command.type === 'browser_scroll') {
      const selector = payload.selector;
      const script = payload.selector
        ? `
            (() => {
              const selector = ${jsValue(selector)};
              const el = document.querySelector(selector);
              if (!el) throw new Error("Element not found: " + selector);
              el.scrollIntoView({ behavior: 'smooth' });
              return { scrolled: true };
            })()
          `
        : `
            (() => {
              const distance = ${payload.direction === 'down' ? 'window.innerHeight / 2' : '-window.innerHeight / 2'};
              window.scrollBy({ top: distance, behavior: 'smooth' });
              return { scrolled: true };
            })()
          `;
      resultData = await runOnActiveWebview(runtime, (webview) => webview.executeJavaScript(script));
    } else if (command.type === 'browser_get_html') {
      resultData = await runOnActiveWebview(runtime, (webview) => webview.executeJavaScript('document.documentElement.outerHTML'));
    } else if (command.type === 'browser_screenshot') {
      resultData = await runOnActiveWebview(runtime, async (webview) => {
        const wcId = webview.getWebContentsId();
        if (window.electronAPI?.captureWebview) {
          return window.electronAPI.captureWebview(wcId);
        }
        throw new Error('Electron API captureWebview is not available');
      });
    } else if (command.type === 'browser_render_html') {
      const rawHtml = payload.html ?? '';
      const pageTitle = payload.title || 'Apresentação IA';
      const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(rawHtml)}`;
      const newId = `tab-${Date.now()}`;
      runtime.setTabs((current) => [...current, { id: newId, title: pageTitle, url: dataUrl, loading: false }]);
      runtime.setActiveTabId(newId);
      await runtime.waitForWebviewReady(newId, 8000);
      resultData = { tabId: newId, success: true };
    } else if (command.type === 'whatsapp_list_chats') {
      resultData = await runOnActiveWebview(runtime, (webview) =>
        webview.executeJavaScript(`
          (() => {
            const chats = [];
            const seen = new Set();
            const spans = document.querySelectorAll('span[dir="auto"]');
            spans.forEach(span => {
              const title = span.getAttribute('title') || span.textContent;
              if (title && span.closest('#pane-side') && !seen.has(title)) {
                seen.add(title);
                chats.push({ name: title });
              }
            });
            if (chats.length === 0) {
              document.querySelectorAll('[role="row"]').forEach(row => {
                const titleEl = row.querySelector('span[title]');
                if (titleEl) {
                  const name = titleEl.getAttribute('title');
                  if (name && !seen.has(name)) {
                    seen.add(name);
                    chats.push({ name });
                  }
                }
              });
            }
            return { chats: chats.slice(0, 15) };
          })()
        `),
      );
    } else if (command.type === 'whatsapp_read_chat') {
      const chatName = payload.chatName;
      resultData = await runOnActiveWebview(runtime, (webview) =>
        webview.executeJavaScript(`
          (async () => {
            const chatName = ${jsValue(chatName)};
            let chatEl = null;
            const spans = document.querySelectorAll('span[dir="auto"]');
            for (const span of spans) {
              if ((span.getAttribute('title') || span.textContent) === chatName && span.closest('#pane-side')) {
                chatEl = span.closest('[role="row"]') || span.closest('div[role="listitem"]') || span;
                break;
              }
            }
            if (!chatEl) {
              const els = document.querySelectorAll('span[title]');
              for (const el of els) {
                if (el.getAttribute('title') === chatName) {
                  chatEl = el;
                  break;
                }
              }
            }
            if (!chatEl) throw new Error("Chat não encontrado: " + chatName);
            chatEl.click();
            await new Promise(r => setTimeout(r, 1500));

            const messages = [];
            const msgElements = document.querySelectorAll('.message-in, .message-out');
            msgElements.forEach(el => {
              const isOut = el.classList.contains('message-out');
              const textEl = el.querySelector('.copyable-text span');
              const text = textEl ? textEl.textContent : el.textContent;
              const timeEl = el.querySelector('div[data-pre-plain-text]');
              const timeInfo = timeEl ? timeEl.getAttribute('data-pre-plain-text') : '';
              messages.push({
                sender: isOut ? 'me' : 'them',
                text: text ? text.trim() : '',
                time: timeInfo || ''
              });
            });
            return { chatName, messages: messages.slice(-15) };
          })()
        `),
      );
    } else if (command.type === 'whatsapp_send_message') {
      const chatName = payload.chatName;
      const msgStr = JSON.stringify(payload.message ?? '');
      resultData = await runOnActiveWebview(runtime, (webview) =>
        webview.executeJavaScript(`
          (async () => {
            const chatName = ${jsValue(chatName)};
            let activeHeader = document.querySelector('header span[dir="auto"]');
            let isCurrent = activeHeader && (activeHeader.getAttribute('title') || activeHeader.textContent) === chatName;
            if (!isCurrent) {
              let chatEl = null;
              const spans = document.querySelectorAll('span[dir="auto"]');
              for (const span of spans) {
                if ((span.getAttribute('title') || span.textContent) === chatName && span.closest('#pane-side')) {
                  chatEl = span.closest('[role="row"]') || span.closest('div[role="listitem"]') || span;
                  break;
                }
              }
              if (!chatEl) {
                const els = document.querySelectorAll('span[title]');
                for (const el of els) {
                  if (el.getAttribute('title') === chatName) {
                    chatEl = el;
                    break;
                  }
                }
              }
              if (!chatEl) throw new Error("Chat não encontrado para enviar mensagem: " + chatName);
              chatEl.click();
              await new Promise(r => setTimeout(r, 1500));
            }
            const inputEl = document.querySelector('div[contenteditable="true"][data-tab="10"]') ||
                            document.querySelector('footer div[contenteditable="true"]') ||
                            document.querySelector('div[role="textbox"]');
            if (!inputEl) throw new Error("Campo de digitação do WhatsApp Web não encontrado.");
            inputEl.focus();
            document.execCommand('insertText', false, ${msgStr});
            await new Promise(r => setTimeout(r, 200));
            const sendBtn = document.querySelector('span[data-icon="send"]') ||
                            document.querySelector('button span[data-icon="send"]')?.parentElement;
            if (sendBtn) {
              sendBtn.click();
            } else {
              const enterEvent = new KeyboardEvent('keydown', {
                key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true
              });
              inputEl.dispatchEvent(enterEvent);
            }
            return { success: true };
          })()
        `),
      );
    } else if (command.type === 'whatsapp_search') {
      const query = payload.query;
      resultData = await runOnActiveWebview(runtime, (webview) =>
        webview.executeJavaScript(`
          (async () => {
            const query = ${jsValue(query)};
            const searchInput = document.querySelector('div[contenteditable="true"][data-tab="3"]') ||
                                document.querySelector('div.lexical-rich-text-input div[contenteditable="true"]') ||
                                document.querySelector('input[type="text"][placeholder*="pesquisar"]');
            if (!searchInput) throw new Error("Caixa de pesquisa do WhatsApp Web não encontrada.");
            searchInput.focus();
            document.execCommand('selectAll', false, null);
            document.execCommand('delete', false, null);
            document.execCommand('insertText', false, query);
            return { success: true };
          })()
        `),
      );
    } else {
      throw new Error(`Unknown command type: ${command.type}`);
    }

    await reportResult({
      commandId: command.id,
      success: true,
      data: resultData,
    });

    emitBrowserAutomationLogUpdate(logId, { status: 'success' });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);

    await reportResult({
      commandId: command.id,
      success: false,
      error: errorMsg,
    });

    emitBrowserAutomationLogUpdate(logId, { status: 'error', error: errorMsg });
  }
}
