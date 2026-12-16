import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import * as pdfjsLib from 'pdfjs-dist';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { LinkButton } from '@/client/lilka/components/atoms/LinkButton';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { DocumentViewerProps } from '../../types';
import styles from './PdfViewer.module.css';

// Configure the pdf.js worker exactly once, at module scope. The worker file
// is resolved through Vite's asset pipeline so everything stays offline — no CDN.
if (typeof window !== 'undefined' && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
  // @ts-expect-error import.meta.url is provided by Vite/ESM at runtime
  const workerUrl = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl.toString();
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 3;
const SCALE_STEP = 0.25;

/** True for cancellation errors that pdf.js throws when a render/load is aborted. */
function isCancellation(err: unknown): boolean {
  return err instanceof Error && (err.name === 'RenderingCancelledException' || err.name === 'AbortException');
}

export function PdfViewer({ ctx }: DocumentViewerProps) {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.25);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const canvasRefs = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const textLayerRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const registerCanvas = useCallback((pageNumber: number, el: HTMLCanvasElement | null) => {
    if (el) canvasRefs.current.set(pageNumber, el);
    else canvasRefs.current.delete(pageNumber);
  }, []);

  const registerTextLayer = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) textLayerRefs.current.set(pageNumber, el);
    else textLayerRefs.current.delete(pageNumber);
  }, []);

  // Load the document from the Range-enabled asset URL.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadKey intentionally re-triggers the load on retry.
  useEffect(() => {
    let cancelled = false;
    const loadingTask = pdfjsLib.getDocument({ url: ctx.assetUrl });

    setLoading(true);
    setError(null);
    setPdfDoc(null);
    setNumPages(0);

    (async () => {
      try {
        const doc = await loadingTask.promise;
        if (cancelled) return;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setLoading(false);
      } catch (err) {
        if (cancelled || isCancellation(err)) return;
        setError(err instanceof Error ? err.message : uiText('code.could.not.open.the.pdf.88a466'));
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      // Destroying the loading task aborts pending requests and tears down the
      // worker + document proxy — the type-safe way to release resources in v6.
      void loadingTask.destroy();
    };
  }, [ctx.assetUrl, reloadKey]);

  // Render every page whenever the document or zoom level changes.
  useEffect(() => {
    if (!pdfDoc || numPages === 0) return;

    let cancelled = false;
    const tasks: RenderTask[] = [];
    const textLayers: Array<{ cancel: () => void }> = [];
    const outputScale = window.devicePixelRatio || 1;

    (async () => {
      for (let pageNumber = 1; pageNumber <= numPages; pageNumber += 1) {
        if (cancelled) return;
        try {
          const page = await pdfDoc.getPage(pageNumber);
          if (cancelled) return;

          const canvas = canvasRefs.current.get(pageNumber);
          if (!canvas) continue;

          const viewport = page.getViewport({ scale });
          canvas.width = Math.floor(viewport.width * outputScale);
          canvas.height = Math.floor(viewport.height * outputScale);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;

          // v6 derives the 2D context from `canvas`; passing `canvasContext`
          // alongside a non-null canvas is the deprecated path, so we avoid it.
          const task = page.render({
            canvas,
            viewport,
            transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
          });
          tasks.push(task);
          await task.promise;
          if (cancelled) return;

          const textLayerContainer = textLayerRefs.current.get(pageNumber);
          if (textLayerContainer && typeof pdfjsLib.TextLayer === 'function') {
            textLayerContainer.innerHTML = '';
            textLayerContainer.style.width = `${Math.floor(viewport.width)}px`;
            textLayerContainer.style.height = `${Math.floor(viewport.height)}px`;
            textLayerContainer.style.setProperty('--scale-factor', String(viewport.scale));
            const textLayer = new pdfjsLib.TextLayer({
              textContentSource: page.streamTextContent(),
              container: textLayerContainer,
              viewport,
            });
            textLayers.push(textLayer);
            await textLayer.render().catch((err) => {
              if (!cancelled && !isCancellation(err)) {
                console.warn('[pdf-viewer] text layer render skipped:', err);
              }
            });
          }
        } catch (err) {
          if (cancelled || isCancellation(err)) continue;
          setError(err instanceof Error ? err.message : uiText('code.could.not.render.the.pdf.e5484c'));
          return;
        }
      }
    })();

    return () => {
      cancelled = true;
      for (const task of tasks) task.cancel();
      for (const layer of textLayers) layer.cancel();
    };
  }, [pdfDoc, numPages, scale]);

  const pageNumbers = useMemo(() => Array.from({ length: numPages }, (_, i) => i + 1), [numPages]);

  const zoomOut = useCallback(() => {
    setScale((s) => Math.max(MIN_SCALE, Math.round((s - SCALE_STEP) * 100) / 100));
  }, []);
  const zoomIn = useCallback(() => {
    setScale((s) => Math.min(MAX_SCALE, Math.round((s + SCALE_STEP) * 100) / 100));
  }, []);

  const askAi = useCallback(() => {
    ctx.ai.compose('Resuma este PDF e destaque os pontos principais.', {
      attachmentPath: ctx.descriptor.path,
    });
  }, [ctx]);

  return (
    <Stack className={styles.root}>
      <div className={styles.toolbar}>
        <Inline gap={4} align="center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            iconOnly
            onClick={zoomOut}
            disabled={loading || !!error || scale <= MIN_SCALE}
            title={uiText('components.zoom.out.5cfd8d')}
            aria-label={uiText('components.zoom.out.5cfd8d')}
          >
            <Icon name="Minus" size="sm" />
          </Button>
          <Text as="span" size={12} tone="secondary" className={styles.zoomLabel}>
            {Math.round(scale * 100)}%
          </Text>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            iconOnly
            onClick={zoomIn}
            disabled={loading || !!error || scale >= MAX_SCALE}
            title={uiText('components.zoom.in.3f2e3f')}
            aria-label={uiText('components.zoom.in.3f2e3f')}
          >
            <Icon name="Plus" size="sm" />
          </Button>
        </Inline>

        {numPages > 0 && (
          <Text as="span" size={12} tone="muted">
            {numPages} {numPages === 1 ? uiText('code.page.fe34fd') : uiText('code.pages.8f053a')}
          </Text>
        )}

        <div className={styles.spacer} />

        <Button type="button" variant="ghost" size="sm" onClick={askAi} title={uiText('code.ask.ai.about.this.pdf.e8963b')}>
          <Icon name="Sparkles" size="sm" />
          <span>{uiText('components.ask.ai.5d7b75')}</span>
        </Button>

        <LinkButton variant="ghost" size="sm" href={ctx.assetUrl} download={ctx.descriptor.name} title={uiText('code.download.file.7777aa')}>
          <Icon name="Download" size="sm" />
          <span>{uiText('components.download.aaf7c7')}</span>
        </LinkButton>
      </div>

      <div className={styles.content}>
        {loading && (
          <Inline align="center" justify="center" className={styles.loadingState}>
            {uiText('code.loading.pdf.30c0da')}
          </Inline>
        )}

        {error && !loading && (
          <Stack gap={12} align="center" justify="center" className={styles.errorState}>
            <span>
              {uiText('code.error.loading.pdf.7d5b12')} {error}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => setReloadKey((k) => k + 1)}>
              <Icon name="Refresh" size="sm" />
              <span>{uiText('components.try.again.04fc24')}</span>
            </Button>
          </Stack>
        )}

        {!loading && !error && (
          <Stack gap={16} align="center">
            {pageNumbers.map((pageNumber) => (
              <div key={pageNumber} className={styles.pageFrame} data-selection-line={pageNumber}>
                <canvas ref={(el) => registerCanvas(pageNumber, el)} className={styles.pageCanvas} />
                <div ref={(el) => registerTextLayer(pageNumber, el)} className={styles.textLayer} />
              </div>
            ))}
          </Stack>
        )}
      </div>
    </Stack>
  );
}

export default PdfViewer;
