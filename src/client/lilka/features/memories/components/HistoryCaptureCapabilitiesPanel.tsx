import type { HistoryCaptureCapabilities } from '@/server/shared/schemas/history-capture-capabilities';

export function HistoryCaptureCapabilitiesPanel({ capabilities }: { capabilities?: HistoryCaptureCapabilities }) {
  if (!capabilities) return null;
  return (
    <details>
      <summary>Capacidades de captura deste dispositivo</summary>
      <p style={{ fontSize: 12 }}>
        Plataforma: {capabilities.platform}. Esta lista informa adaptadores implementados, não confirma permissões nem captura bem-sucedida.
      </p>
      <p style={{ fontSize: 12 }}>
        Imagem:{' '}
        {capabilities.screenshotAdapter === 'electron' ? 'adaptador presente; depende de permissão e superfície selecionada' : 'adaptador não implementado'}.
      </p>
      {capabilities.platform === 'linux' && (
        <p style={{ fontSize: 12 }}>
          Sessão Linux: {capabilities.linuxSession ?? 'unknown'}. Integração de sessão com portal Wayland:{' '}
          {capabilities.waylandPortalSession === 'not-implemented'
            ? 'não implementada; a presença do adaptador Electron não comprova suporte Wayland'
            : 'não informada por esta versão do aplicativo'}
          .
        </p>
      )}
      <p style={{ fontSize: 12 }}>
        Texto de acessibilidade:{' '}
        {capabilities.accessibilityAdapter === 'not-implemented'
          ? 'não implementado nesta plataforma; imagens não equivalem a captura textual'
          : 'adaptador presente; depende de permissão e conteúdo acessível na janela'}
        .
      </p>
      <p style={{ fontSize: 12 }}>
        Identidade nativa da janela ativa:{' '}
        {capabilities.activeWindowIdentity !== 'not-implemented' ? 'adaptador presente' : 'não implementada nesta plataforma'}.
      </p>
      {capabilities.platform === 'linux' && (
        <p style={{ fontSize: 12 }}>
          No Linux/X11, a captura exige Python 3 com GI/AT-SPI, serviço de acessibilidade da sessão e xprop. O pacote Debian declara essas dependências;
          AppImage depende da instalação no sistema. A sessão Wayland ainda não tem integração de identidade e acessibilidade para esta captura. Esta lista não
          verifica se os componentes estão disponíveis.
        </p>
      )}
      <p style={{ fontSize: 12 }}>
        Vínculo por pasta:{' '}
        {capabilities.documentPathAdapter === 'mac-ax-document'
          ? 'adaptador presente; exige caminho de documento fornecido pelo aplicativo e verificado no disco'
          : 'leitura do caminho do documento não implementada nesta plataforma'}
        . Títulos de janelas não determinam o projeto.
      </p>
      <p style={{ fontSize: 12 }}>
        Origem de sites:{' '}
        {capabilities.browserOriginApps.length
          ? `adaptadores para ${capabilities.browserOriginApps.join(', ')}; dependem de Automação autorizada`
          : 'sem adaptador implementado nesta plataforma'}
        .
      </p>
    </details>
  );
}
