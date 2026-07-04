import React, { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { onBrowserAutomationLogAdd, onBrowserAutomationLogUpdate } from '@/client/lilka/features/browser/browser-command-events';
import {
  getBridgeConnectionState,
  onBridgeConnectionStateChange,
  type BridgeConnectionState,
} from '@/client/lilka/features/browser/bridge-connection-state';
import {
  registerBrowserRuntime,
  unregisterBrowserRuntime,
  type BrowserWebview,
} from '@/client/lilka/features/browser/browser-runtime';
import type { ProjectScope } from '@/client/lilka/features/projects/types';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { isElectron } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';

declare global {
  // biome-ignore lint/style/useNamingConvention: React custom intrinsic elements are declared through the JSX namespace.
  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<React.HTMLAttributes<HTMLWebViewElement>, HTMLWebViewElement> & {
        src?: string;
        preload?: string;
        partition?: string;
        allowpopups?: string | boolean;
        disablewebsecurity?: string;
      };
    }
  }
}

interface Tab {
  id: string;
  title: string;
  url: string;
  loading: boolean;
  favicon?: string;
}

interface AutomationLog {
  id: string;
  type: string;
  selector?: string;
  url?: string;
  text?: string;
  timestamp: string;
  status: 'pending' | 'success' | 'error';
  error?: string;
}

type BrowserNavigationEvent = Event & { url: string };
type BrowserTitleEvent = Event & { title: string };
type BrowserFaviconEvent = Event & { favicons?: string[] };

interface BrowserChatMessage {
  id: string;
  role: string;
  content?: string | Array<{ text?: string }>;
}

interface BrowserToolCall {
  id: string;
  name: string;
  status: string;
}

interface BrowserPageProps {
  projectScope?: ProjectScope | null;
}

const GLOBAL_BROWSER_PARTITION = 'persist:lilka-browser-global';

function browserPartitionForProject(projectId?: string | null): string {
  return projectId ? `persist:lilka-project-browser:${projectId}` : GLOBAL_BROWSER_PARTITION;
}

function executorStatusLabel(state: BridgeConnectionState, runtimeReady: boolean, serverHasSubscriber: boolean): string {
  if (!isElectron()) return 'Disponível apenas no Lilka Desktop';
  if (state === 'connecting') return 'Conectando executor…';
  if (state !== 'connected') return 'Executor desconectado';
  if (!runtimeReady) return 'Abra esta página para executar comandos';
  if (!serverHasSubscriber) return 'Aguardando assinatura SSE';
  return 'Executor pronto';
}

function executorStatusColor(state: BridgeConnectionState, runtimeReady: boolean, serverHasSubscriber: boolean): string {
  if (!isElectron() || state !== 'connected' || !runtimeReady || !serverHasSubscriber) {
    return 'var(--lk-warning, #d97706)';
  }
  return 'var(--lk-success, #16a34a)';
}

const pageContainerStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'row',
  height: '100%',
  background: 'var(--lk-bg)',
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
};

const browserMainStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  height: '100%',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg-2)',
  borderBottom: '1px solid var(--lk-border)',
};

const tabsContainerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  padding: '6px 8px 0',
  gap: 4,
  overflowX: 'auto',
};

const activeTabStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  color: 'var(--lk-accent)',
  border: '1px solid var(--lk-border)',
  borderBottom: 'none',
  borderTopLeftRadius: 'var(--lk-r-sm)',
  borderTopRightRadius: 'var(--lk-r-sm)',
  padding: '6px 12px 4px',
  fontSize: '12px',
  fontWeight: 600,
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  cursor: 'pointer',
  minWidth: 120,
  maxWidth: 200,
  position: 'relative',
};

const tabStyle: CSSProperties = {
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  border: '1px solid transparent',
  borderBottom: 'none',
  borderTopLeftRadius: 'var(--lk-r-sm)',
  borderTopRightRadius: 'var(--lk-r-sm)',
  padding: '6px 12px 4px',
  fontSize: '12px',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  cursor: 'pointer',
  minWidth: 120,
  maxWidth: 200,
};

const controlsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  padding: '6px 10px',
  gap: 8,
  background: 'var(--lk-panel)',
  borderBottom: '1px solid var(--lk-border)',
};

const inputStyle: CSSProperties = {
  flex: 1,
  height: 28,
  borderRadius: 'var(--lk-r-sm)',
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  padding: '0 10px',
  fontSize: '12px',
  color: 'var(--lk-fg)',
};

const sidebarStyle: CSSProperties = {
  width: 280,
  borderLeft: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  display: 'flex',
  flexDirection: 'column',
  fontSize: '12px',
};

const modalBackdropStyle: CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  background: 'rgba(0, 0, 0, 0.4)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000,
  backdropFilter: 'blur(2px)',
};

const modalStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  borderRadius: 'var(--lk-r-lg)',
  border: '1px solid var(--lk-border)',
  boxShadow: 'var(--lk-sh-pop)',
  width: 500,
  maxWidth: '90%',
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};

function BrowserChatPanel({ conversationId }: { conversationId: string }) {
  const [chatInput, setChatInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const {
    messages,
    streaming,
    send,
    isLoading: isStreamLoading,
  } = useConversationStream({
    conversationId,
  });

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  });

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column' }}>
        {isStreamLoading && messages.length === 0 ? (
          <div style={{ color: 'var(--lk-fg-3)', textAlign: 'center', padding: '40px 0', fontSize: '11px' }}>Carregando chat...</div>
        ) : messages.length === 0 ? (
          <div style={{ color: 'var(--lk-fg-3)', textAlign: 'center', padding: '40px 20px', fontSize: '11px', lineHeight: '1.5' }}>
            Digite uma instrução para o Assistente Geral (ex: "abra o site da Google e pesquise por clima"). Ele controlará o navegador ao vivo!
          </div>
        ) : (
          (messages as BrowserChatMessage[]).map((msg) => {
            const isUser = msg.role === 'user';
            const text = typeof msg.content === 'string' ? msg.content : msg.content?.[0]?.text || '';
            if (!text.trim()) return null;
            return (
              <div
                key={msg.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: isUser ? 'flex-end' : 'flex-start',
                  marginBottom: 12,
                }}
              >
                <span
                  style={{
                    fontSize: '10px',
                    color: 'var(--lk-fg-3)',
                    marginBottom: 2,
                    fontWeight: 600,
                    paddingLeft: isUser ? 0 : 4,
                    paddingRight: isUser ? 4 : 0,
                  }}
                >
                  {isUser ? 'Você' : 'Assistente'}
                </span>
                <div
                  style={{
                    background: isUser ? 'var(--lk-bg-3)' : 'var(--lk-panel)',
                    border: '1px solid var(--lk-border)',
                    borderRadius: 'var(--lk-r-sm)',
                    padding: '6px 10px',
                    color: 'var(--lk-fg)',
                    fontSize: '11px',
                    maxWidth: '90%',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    boxShadow: 'var(--lk-sh-1)',
                  }}
                >
                  {text}
                </div>
              </div>
            );
          })
        )}

        {streaming && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              marginBottom: 12,
            }}
          >
            <span style={{ fontSize: '10px', color: 'var(--lk-fg-3)', marginBottom: 2, fontWeight: 600, paddingLeft: 4 }}>Assistente</span>
            <div
              style={{
                background: 'var(--lk-panel)',
                border: '1px solid var(--lk-border)',
                borderRadius: 'var(--lk-r-sm)',
                padding: '6px 10px',
                color: 'var(--lk-fg)',
                fontSize: '11px',
                maxWidth: '90%',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                boxShadow: 'var(--lk-sh-1)',
              }}
            >
              {streaming.text || <span style={{ opacity: 0.5 }}>Pensando...</span>}

              {streaming.toolCalls && streaming.toolCalls.length > 0 && (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {(streaming.toolCalls as BrowserToolCall[]).map((tc) => (
                    <div
                      key={tc.id}
                      style={{
                        fontSize: '9px',
                        color: 'var(--lk-accent)',
                        fontFamily: 'monospace',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        background: 'var(--lk-bg-3)',
                        padding: '2px 6px',
                        borderRadius: 'var(--lk-r-sm)',
                        border: '1px dashed var(--lk-accent-soft)',
                      }}
                    >
                      <Icon name="Tool" size="sm" style={{ width: 10, height: 10 }} />
                      <span>
                        {tc.name.replace('browser_', '').toUpperCase()}: {tc.status === 'running' ? 'Executando...' : tc.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div
        style={{
          padding: '8px 10px',
          borderTop: '1px solid var(--lk-border)',
          background: 'var(--lk-bg-2)',
          display: 'flex',
          gap: 6,
          alignItems: 'center',
        }}
      >
        <input
          type="text"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const text = chatInput.trim();
              if (text) {
                send(text);
                setChatInput('');
              }
            }
          }}
          placeholder="Peça para o agente..."
          style={{
            flex: 1,
            height: 28,
            borderRadius: 'var(--lk-r-sm)',
            border: '1px solid var(--lk-border)',
            background: 'var(--lk-bg-3)',
            padding: '0 8px',
            fontSize: '11px',
            color: 'var(--lk-fg)',
            outline: 'none',
          }}
        />
        <button
          type="button"
          onClick={() => {
            const text = chatInput.trim();
            if (text) {
              send(text);
              setChatInput('');
            }
          }}
          style={{
            height: 28,
            width: 28,
            borderRadius: 'var(--lk-r-sm)',
            background: 'var(--lk-accent)',
            border: 'none',
            color: '#ffffff',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="Send" size="sm" style={{ width: 12, height: 12 }} />
        </button>
      </div>
    </div>
  );
}

export function BrowserPage({ projectScope = null }: BrowserPageProps) {
  const navigate = useNavigate();
  const browserPartition = useMemo(() => browserPartitionForProject(projectScope?.projectId), [projectScope?.projectId]);
  const browserProfileLabel = projectScope?.project.name ? `Projeto: ${projectScope.project.name}` : 'Perfil global do navegador';
  const [tabs, setTabs] = useState<Tab[]>([{ id: 'tab-1', title: 'Google', url: 'https://google.com', loading: false }]);
  const [activeTabId, setActiveTabId] = useState<string>('tab-1');
  const [addressInput, setAddressInput] = useState<string>('https://google.com');
  const [agentControlActive, setAgentControlActive] = useState<boolean>(true);
  const [automationLogs, setAutomationLogs] = useState<AutomationLog[]>([]);
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [selectedProfile, setSelectedProfile] = useState<string>('');

  // Profile import options
  const [importCookies, setImportCookies] = useState(true);
  const [importBookmarks, setImportBookmarks] = useState(true);
  const [importHistory, setImportHistory] = useState(true);

  const [importStatus, setImportStatus] = useState<string>('');
  const [bridgeState, setBridgeState] = useState<BridgeConnectionState>(() => getBridgeConnectionState().state);

  // Agential Chat states
  const [sidebarTab, setSidebarTab] = useState<'chat' | 'logs'>('chat');
  const [browserConversationId, setBrowserConversationId] = useState<string | null>(null);

  // tRPC Hooks
  const queryConversations = trpc.conversationRouter.queryConversations.useQuery({});
  const queryAgents = trpc.agentRouter.queryAgents.useQuery();
  const createConversationMutation = trpc.conversationRouter.createConversation.useMutation();

  // Resolve or create browser conversation on mount
  useEffect(() => {
    if (queryConversations.data && !browserConversationId && !createConversationMutation.isPending) {
      const existing = queryConversations.data.find((c) => c.surface === ConversationSurface.BROWSER);
      if (existing) {
        setBrowserConversationId(existing.id);
      } else if (queryAgents.data && queryAgents.data.length > 0) {
        const defaultAgent = queryAgents.data.find((a) => a.name === 'Assistente Geral') || queryAgents.data[0];
        createConversationMutation
          .mutateAsync({
            title: 'Navegador Agêntico',
            kind: ConversationKind.AGENT,
            surface: ConversationSurface.BROWSER,
            targetId: defaultAgent.id,
            targetName: defaultAgent.name,
          })
          .then((newConv) => {
            setBrowserConversationId(newConv.id);
          })
          .catch((err) => {
            console.error('Failed to create browser conversation:', err);
          });
      }
    }
  }, [queryConversations.data, queryAgents.data, browserConversationId, createConversationMutation.isPending, createConversationMutation.mutateAsync]);

  const activeTab = tabs.find((t) => t.id === activeTabId);

  const tabsRef = useRef(tabs);
  const activeTabIdRef = useRef(activeTabId);
  const agentControlActiveRef = useRef(agentControlActive);
  const webviewRefs = useRef<Record<string, BrowserWebview | null>>({});
  const webviewReadyRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    tabsRef.current = tabs;
  }, [tabs]);

  useEffect(() => {
    activeTabIdRef.current = activeTabId;
  }, [activeTabId]);

  useEffect(() => {
    agentControlActiveRef.current = agentControlActive;
  }, [agentControlActive]);

  const waitForWebviewReady = useCallback(async (tabId: string, timeoutMs = 8000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (webviewRefs.current[tabId] && webviewReadyRef.current[tabId]) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  }, []);

  useEffect(() => {
    if (!isElectron()) return;

    registerBrowserRuntime({
      getActiveTabId: () => activeTabIdRef.current,
      getTabs: () => tabsRef.current,
      getWebview: (tabId) => webviewRefs.current[tabId] ?? null,
      isWebviewReady: (tabId) => Boolean(webviewReadyRef.current[tabId]),
      waitForWebviewReady,
      setTabs,
      setActiveTabId,
      isAgentControlActive: () => agentControlActiveRef.current,
    });

    return () => unregisterBrowserRuntime();
  }, [waitForWebviewReady]);

  useEffect(() => {
    const unsubscribe = onBridgeConnectionStateChange((state) => {
      setBridgeState(state);
    });
    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const offAdd = onBrowserAutomationLogAdd((entry) => {
      setAutomationLogs((current) => [entry, ...current]);
    });
    const offUpdate = onBrowserAutomationLogUpdate((id, patch) => {
      setAutomationLogs((current) => current.map((log) => (log.id === id ? { ...log, ...patch } : log)));
    });
    return () => {
      offAdd();
      offUpdate();
    };
  }, []);

  // tRPC Hooks
  const detectProfilesQuery = trpc.browserRouter.detectProfiles.useQuery(undefined, {
    enabled: isImportModalOpen,
  });
  const importProfileMutation = trpc.browserRouter.importProfile.useMutation();
  const executorStatusQuery = trpc.browserRouter.getExecutorStatus.useQuery(undefined, {
    enabled: isElectron(),
    refetchInterval: 5000,
  });

  // Sync address input when active tab changes
  useEffect(() => {
    if (activeTab) {
      setAddressInput(activeTab.url);
    }
  }, [activeTab]);

  // Hook up event listeners for webviews
  const setupWebviewListeners = useCallback(
    (tabId: string, webview: HTMLWebViewElement | null) => {
      if (!webview) return;

      const onStartLoading = () => {
        webviewReadyRef.current[tabId] = false;
        setTabs((current) => current.map((t) => (t.id === tabId ? { ...t, loading: true } : t)));
      };

      const onDomReady = () => {
        webviewReadyRef.current[tabId] = true;
      };

      const onStopLoading = () => {
        setTabs((current) => current.map((t) => (t.id === tabId ? { ...t, loading: false } : t)));
      };

      const onNavigate: EventListener = (event) => {
        const e = event as BrowserNavigationEvent;
        setTabs((current) => current.map((t) => (t.id === tabId ? { ...t, url: e.url } : t)));
        if (tabId === activeTabId) {
          setAddressInput(e.url);
        }
      };

      const onTitleUpdate: EventListener = (event) => {
        const e = event as BrowserTitleEvent;
        setTabs((current) => current.map((t) => (t.id === tabId ? { ...t, title: e.title } : t)));
      };

      const onFaviconUpdate: EventListener = (event) => {
        const e = event as BrowserFaviconEvent;
        const favicon = e.favicons?.[0];
        if (favicon) {
          setTabs((current) => current.map((t) => (t.id === tabId ? { ...t, favicon } : t)));
        }
      };

      webview.addEventListener('did-start-loading', onStartLoading);
      webview.addEventListener('dom-ready', onDomReady);
      webview.addEventListener('did-stop-loading', onStopLoading);
      webview.addEventListener('did-navigate', onNavigate);
      webview.addEventListener('did-navigate-in-page', onNavigate);
      webview.addEventListener('page-title-updated', onTitleUpdate);
      webview.addEventListener('page-favicon-updated', onFaviconUpdate);

      return () => {
        webview.removeEventListener('did-start-loading', onStartLoading);
        webview.removeEventListener('dom-ready', onDomReady);
        webview.removeEventListener('did-stop-loading', onStopLoading);
        webview.removeEventListener('did-navigate', onNavigate);
        webview.removeEventListener('did-navigate-in-page', onNavigate);
        webview.removeEventListener('page-title-updated', onTitleUpdate);
        webview.removeEventListener('page-favicon-updated', onFaviconUpdate);
      };
    },
    [activeTabId],
  );

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    for (const tab of tabs) {
      const webview = webviewRefs.current[tab.id];
      if (webview) {
        const cleanup = setupWebviewListeners(tab.id, webview);
        if (cleanup) cleanups.push(cleanup);
      }
    }
    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, [tabs, setupWebviewListeners]);

  const navigateAddress = () => {
    let url = addressInput.trim();
    if (!url) return;

    // Check if it's a URL or search query
    const isUrl = /^(https?:\/\/)?([\da-z.-]+)\.([a-z.]{2,6})([/\w .-]*)*\/?$/.test(url);
    if (!isUrl) {
      url = `https://google.com/search?q=${encodeURIComponent(url)}`;
    } else if (!/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }

    setTabs((current) => current.map((t) => (t.id === activeTabId ? { ...t, url } : t)));
    setAddressInput(url);

    const webview = webviewRefs.current[activeTabId];
    if (webview) {
      webview.src = url;
    }
  };

  const handleBack = () => {
    const webview = webviewRefs.current[activeTabId];
    if (webview?.canGoBack()) {
      webview.goBack();
    }
  };

  const handleForward = () => {
    const webview = webviewRefs.current[activeTabId];
    if (webview?.canGoForward()) {
      webview.goForward();
    }
  };

  const handleReload = () => {
    const webview = webviewRefs.current[activeTabId];
    if (webview) {
      webview.reload();
    }
  };

  const createNewTab = () => {
    const newId = `tab-${Date.now()}`;
    setTabs((current) => [...current, { id: newId, title: 'Nova Guia', url: 'https://google.com', loading: false }]);
    setActiveTabId(newId);
  };

  const closeTab = (e: React.MouseEvent, idToClose: string) => {
    e.stopPropagation();
    if (tabs.length === 1) return; // Keep at least one tab

    const newTabs = tabs.filter((t) => t.id !== idToClose);
    setTabs(newTabs);

    if (activeTabId === idToClose) {
      setActiveTabId(newTabs[newTabs.length - 1].id);
    }

    if (webviewRefs.current[idToClose]) {
      delete webviewRefs.current[idToClose];
    }
    delete webviewReadyRef.current[idToClose];
  };

  const runProfileImport = async () => {
    if (!selectedProfile) return;
    setImportStatus('Importando dados...');
    try {
      const detected = detectProfilesQuery.data ?? [];
      const profile = detected.find((p) => p.profilePath === selectedProfile);
      if (!profile) throw new Error('Perfil não encontrado');

      const result = await importProfileMutation.mutateAsync({
        browser: profile.browser,
        profilePath: profile.profilePath,
        options: {
          cookies: importCookies,
          bookmarks: importBookmarks,
          history: importHistory,
        },
      });

      // Inject cookies into Electron Session
      if (importCookies && result.cookies.length > 0 && window.electronAPI?.injectCookies) {
        setImportStatus('Gravando cookies na sessão...');
        await window.electronAPI.injectCookies({ cookies: result.cookies, partition: browserPartition });
      }

      setImportStatus(`Importação concluída! Cookies: ${result.cookies.length}, Favoritos: ${result.bookmarks.length}, Histórico: ${result.history.length}.`);

      // Auto-reload current webview
      const webview = webviewRefs.current[activeTabId];
      if (webview) {
        setTimeout(() => {
          webview.reload();
        }, 1500);
      }
    } catch (err: unknown) {
      setImportStatus(`Erro ao importar: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const serverHasSubscriber = executorStatusQuery.data?.hasSubscriber ?? false;
  const executorLabel = executorStatusLabel(bridgeState, isElectron(), serverHasSubscriber);
  const executorColor = executorStatusColor(bridgeState, isElectron(), serverHasSubscriber);

  return (
    <div style={pageContainerStyle}>
      <div style={browserMainStyle}>
        <div style={headerStyle}>
          <div
            data-testid="browser-profile-indicator"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 10px',
              borderBottom: '1px solid var(--lk-border)',
              color: 'var(--lk-fg-3)',
              fontSize: 11,
              background: 'var(--lk-bg-2)',
            }}
          >
            <Icon name="Web" size="sm" style={{ width: 13, height: 13 }} />
            <span>{browserProfileLabel}</span>
            <code style={{ fontSize: 10, color: 'var(--lk-fg-4)' }}>{browserPartition}</code>
            <span
              data-testid="browser-executor-status"
              style={{
                marginLeft: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 11,
                color: executorColor,
              }}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: executorColor,
                  display: 'inline-block',
                }}
              />
              {executorLabel}
            </span>
          </div>
          {/* Tab bar */}
          <div style={tabsContainerStyle}>
            {tabs.map((tab) => {
              const active = tab.id === activeTabId;
              return (
                <div
                  key={tab.id}
                  role="tab"
                  tabIndex={0}
                  aria-selected={active}
                  onClick={() => setActiveTabId(tab.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setActiveTabId(tab.id);
                    }
                  }}
                  style={active ? activeTabStyle : tabStyle}
                >
                  {tab.favicon ? (
                    <img src={tab.favicon} alt="" style={{ width: 14, height: 14 }} />
                  ) : (
                    <Icon name="Web" size="sm" style={{ width: 14, height: 14 }} />
                  )}
                  <span className="truncate" style={{ flex: 1 }}>
                    {tab.title}
                  </span>
                  {tabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => closeTab(e, tab.id)}
                      className="hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-full p-0.5 flex items-center justify-center"
                      style={{ border: 'none', background: 'transparent' }}
                    >
                      <Icon name="X" size="sm" style={{ width: 10, height: 10 }} />
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={createNewTab}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--lk-fg-3)',
                padding: '4px 8px',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <Icon name="Plus" size="sm" style={{ width: 16, height: 16 }} />
            </button>
          </div>

          {/* Navigation Controls */}
          <div style={controlsStyle}>
            <button
              type="button"
              onClick={handleBack}
              className="p-1 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded"
              style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}
            >
              <Icon name="ChevL" size="sm" style={{ width: 16, height: 16, color: 'var(--lk-fg)' }} />
            </button>
            <button
              type="button"
              onClick={handleForward}
              className="p-1 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded"
              style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}
            >
              <Icon name="ChevR" size="sm" style={{ width: 16, height: 16, color: 'var(--lk-fg)' }} />
            </button>
            <button
              type="button"
              onClick={handleReload}
              className="p-1 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded"
              style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}
            >
              <Icon name="Refresh" size="sm" style={{ width: 16, height: 16, color: 'var(--lk-fg)' }} />
            </button>

            <input
              type="text"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && navigateAddress()}
              style={inputStyle}
              placeholder="Digite um endereço ou pesquise no Google"
            />

            {/* Agent connection toggle */}
            <button
              type="button"
              onClick={() => setAgentControlActive(!agentControlActive)}
              className="p-1 rounded flex items-center gap-1.5 px-2 text-xs font-semibold"
              style={{
                background: agentControlActive ? 'var(--lk-accent-soft)' : 'var(--lk-bg-3)',
                color: agentControlActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                border: `1px solid ${agentControlActive ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                cursor: 'pointer',
              }}
            >
              <Icon name="Agents" size="sm" style={{ width: 14, height: 14 }} />
              {agentControlActive ? 'Controle de Agente Ativo' : 'Agente Pausado'}
            </button>

            {/* Profile Import Button */}
            <button
              type="button"
              onClick={() => {
                setIsImportModalOpen(true);
                setImportStatus('');
              }}
              className="p-1 rounded flex items-center gap-1.5 px-2 text-xs font-semibold"
              style={{
                background: 'var(--lk-panel)',
                color: 'var(--lk-fg)',
                border: '1px solid var(--lk-border)',
                cursor: 'pointer',
              }}
            >
              <Icon name="LogIn" size="sm" style={{ width: 14, height: 14 }} />
              Importar Perfil
            </button>

            {/* Connectors Button */}
            <button
              type="button"
              onClick={() => navigate('/connectors')}
              className="p-1 rounded flex items-center gap-1.5 px-2 text-xs font-semibold"
              style={{
                background: 'var(--lk-panel)',
                color: 'var(--lk-fg)',
                border: '1px solid var(--lk-border)',
                cursor: 'pointer',
              }}
            >
              <Icon name="Tool" size="sm" style={{ width: 14, height: 14 }} />
              Conectores
            </button>
          </div>
        </div>

        {/* WebView Viewports */}
        <div style={{ flex: 1, position: 'relative', background: '#ffffff' }}>
          {!isElectron() ? (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 24,
                background: 'var(--lk-bg-2)',
                color: 'var(--lk-fg-2)',
                fontSize: 13,
                lineHeight: 1.6,
                textAlign: 'center',
              }}
            >
              O navegador agêntico requer o app desktop Lilka (Electron). Execute <code style={{ fontSize: 12 }}>bun run start:dev</code>.
            </div>
          ) : (
            tabs.map((tab) => {
              const active = tab.id === activeTabId;
              return (
                <div
                  key={tab.id}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    visibility: active ? 'visible' : 'hidden',
                    pointerEvents: active ? 'auto' : 'none',
                  }}
                >
                  <webview
                    ref={(el) => {
                      webviewRefs.current[tab.id] = el as BrowserWebview | null;
                      if (!el) {
                        webviewReadyRef.current[tab.id] = false;
                      }
                    }}
                    src={tab.url}
                    partition={browserPartition}
                    {...({ allowpopups: '' } as Record<string, string>)}
                    style={{ width: '100%', height: '100%', border: 'none' }}
                  />
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Sidebar: Agent Automation and Chat Panel */}
      <aside style={sidebarStyle}>
        {/* Sidebar Header Tabs */}
        <div style={{ display: 'flex', borderBottom: '1px solid var(--lk-border)' }}>
          <button
            type="button"
            onClick={() => setSidebarTab('chat')}
            style={{
              flex: 1,
              padding: '10px',
              background: sidebarTab === 'chat' ? 'var(--lk-panel)' : 'transparent',
              border: 'none',
              borderBottom: sidebarTab === 'chat' ? '2px solid var(--lk-accent)' : '2px solid transparent',
              color: sidebarTab === 'chat' ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
              fontWeight: sidebarTab === 'chat' ? 600 : 500,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              fontSize: '11px',
            }}
          >
            <Icon name="Chat" size="sm" style={{ width: 14, height: 14 }} />
            Chat
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab('logs')}
            style={{
              flex: 1,
              padding: '10px',
              background: sidebarTab === 'logs' ? 'var(--lk-panel)' : 'transparent',
              border: 'none',
              borderBottom: sidebarTab === 'logs' ? '2px solid var(--lk-accent)' : '2px solid transparent',
              color: sidebarTab === 'logs' ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
              fontWeight: sidebarTab === 'logs' ? 600 : 500,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              fontSize: '11px',
            }}
          >
            <Icon name="Console" size="sm" style={{ width: 14, height: 14 }} />
            Logs
          </button>
        </div>

        {/* Tab Content: Chat */}
        {sidebarTab === 'chat' &&
          (browserConversationId ? (
            <BrowserChatPanel conversationId={browserConversationId} />
          ) : (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
              <div style={{ color: 'var(--lk-fg-3)', textAlign: 'center', fontSize: '11px' }}>Preparando chat do navegador...</div>
            </div>
          ))}

        {/* Tab Content: Logs */}
        {sidebarTab === 'logs' && (
          <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {automationLogs.length === 0 ? (
              <div style={{ color: 'var(--lk-fg-3)', textAlign: 'center', padding: '40px 0', fontSize: '11px' }}>Nenhuma ação executada pelo agente ainda.</div>
            ) : (
              automationLogs.map((log) => (
                <div
                  key={log.id}
                  style={{
                    background: 'var(--lk-panel)',
                    border: '1px solid var(--lk-border)',
                    borderRadius: 'var(--lk-r-sm)',
                    padding: 8,
                    boxShadow: 'var(--lk-sh-1)',
                    fontSize: '11px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span style={{ fontWeight: 600, color: 'var(--lk-accent)' }}>{log.type.replace('browser_', '').toUpperCase()}</span>
                    <span style={{ fontSize: '10px', color: 'var(--lk-fg-3)' }}>{log.timestamp}</span>
                  </div>
                  {log.url && <div className="truncate text-slate-500 font-mono text-[10px]">{log.url}</div>}
                  {log.selector && (
                    <div className="truncate text-slate-500 font-mono text-[10px]">
                      Seletor: <code style={{ color: 'var(--lk-fg)' }}>{log.selector}</code>
                    </div>
                  )}
                  {log.text && <div className="truncate text-slate-500 text-[10px]">Texto: "{log.text}"</div>}

                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 6, fontSize: '10px' }}>
                    {log.status === 'pending' && (
                      <>
                        <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                        <span className="text-amber-600 font-semibold">Executando...</span>
                      </>
                    )}
                    {log.status === 'success' && (
                      <>
                        <div className="w-2 h-2 rounded-full bg-emerald-500" />
                        <span className="text-emerald-600 font-semibold">Sucesso</span>
                      </>
                    )}
                    {log.status === 'error' && (
                      <>
                        <div className="w-2 h-2 rounded-full bg-rose-500" />
                        <span className="text-rose-600 font-semibold">Erro</span>
                        <div className="text-rose-500 text-[9px] truncate" title={log.error}>
                          {log.error}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </aside>

      {/* Profile Import Modal */}
      {isImportModalOpen && (
        <div style={modalBackdropStyle}>
          <div role="dialog" aria-modal="true" aria-labelledby="browser-profile-import-title" style={modalStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 id="browser-profile-import-title" style={{ fontSize: 14, fontWeight: 650, margin: 0 }}>
                Importar Perfil de Navegador
              </h3>
              <button type="button" onClick={() => setIsImportModalOpen(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}>
                <Icon name="X" size="sm" style={{ width: 16, height: 16 }} />
              </button>
            </div>

            {detectProfilesQuery.isLoading ? (
              <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--lk-fg-3)' }}>Buscando navegadores instalados...</div>
            ) : detectProfilesQuery.data && detectProfilesQuery.data.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <label htmlFor="browser-profile-select" style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-2)' }}>
                  Selecione um Perfil Detectado:
                </label>
                <select
                  id="browser-profile-select"
                  value={selectedProfile}
                  onChange={(e) => setSelectedProfile(e.target.value)}
                  style={{
                    width: '100%',
                    height: 30,
                    borderRadius: 'var(--lk-r-sm)',
                    border: '1px solid var(--lk-border)',
                    padding: '0 8px',
                    fontSize: 12,
                    background: 'var(--lk-bg-2)',
                    color: 'var(--lk-fg)',
                  }}
                >
                  <option value="">-- Escolha um Perfil --</option>
                  {detectProfilesQuery.data.map((profile) => (
                    <option key={profile.profilePath} value={profile.profilePath}>
                      {profile.browser} - {profile.name} ({profile.profilePath.split('/').pop()})
                    </option>
                  ))}
                </select>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-2)' }}>Dados a Importar:</span>

                  <label className="flex items-center gap-2 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={importCookies}
                      onChange={(e) => setImportCookies(e.target.checked)}
                      className="rounded border-slate-300 text-purple-600 focus:ring-purple-500"
                    />
                    Sessão e Cookies (Mantém logins ativos)
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={importBookmarks}
                      onChange={(e) => setImportBookmarks(e.target.checked)}
                      className="rounded border-slate-300 text-purple-600 focus:ring-purple-500"
                    />
                    Favoritos (Links salvos)
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={importHistory}
                      onChange={(e) => setImportHistory(e.target.checked)}
                      className="rounded border-slate-300 text-purple-600 focus:ring-purple-500"
                    />
                    Histórico de Acesso (Últimas URLs)
                  </label>
                </div>

                <div style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    onClick={runProfileImport}
                    disabled={!selectedProfile || importProfileMutation.isPending}
                    style={{
                      width: '100%',
                      height: 32,
                      borderRadius: 'var(--lk-r-sm)',
                      background: 'var(--lk-accent)',
                      color: '#ffffff',
                      border: 'none',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: !selectedProfile || importProfileMutation.isPending ? 0.6 : 1,
                    }}
                  >
                    {importProfileMutation.isPending ? 'Importando...' : 'Iniciar Importação'}
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ color: 'var(--lk-err)', textAlign: 'center', padding: '16px 0' }}>
                Nenhum perfil de navegador Chromium compatível foi localizado no sistema.
              </div>
            )}

            {importStatus && (
              <div
                style={{
                  padding: 10,
                  borderRadius: 'var(--lk-r-sm)',
                  background: importStatus.includes('Erro') ? 'var(--lk-err-soft)' : 'var(--lk-ok-soft)',
                  color: importStatus.includes('Erro') ? 'var(--lk-err)' : 'var(--lk-ok)',
                  fontSize: 11,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {importStatus}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default BrowserPage;
