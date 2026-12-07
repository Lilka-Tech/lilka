import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import * as pdfjsLib from 'pdfjs-dist';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { LinkButton } from '@/client/lilka/components/atoms/LinkButton';
import { t as uiText } from '@/client/lilka/i18n';
import type { DocumentViewerProps } from '../../types';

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

  const registerCanvas = useCallback((pageNumber: number, el: HTMLCanvasElement | null) => {
    if (el) canvasRefs.current.set(pageNumber, el);
    else canvasRefs.current.delete(pageNumber);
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
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        background: 'var(--lk-bg)',
        color: 'var(--lk-fg)',
      }}
    >
      <div
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 'var(--lk-z-sticky)',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 12px',
          background: 'var(--lk-panel)',
          borderBottom: '1px solid var(--lk-border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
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
          <span
            style={{
              minWidth: 48,
              textAlign: 'center',
              fontSize: 12,
              fontVariantNumeric: 'tabular-nums',
              color: 'var(--lk-fg-2)',
            }}
          >
            {Math.round(scale * 100)}%
          </span>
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
        </div>

        {numPages > 0 && (
          <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
            {numPages} {numPages === 1 ? uiText('code.page.fe34fd') : uiText('code.pages.8f053a')}
          </span>
        )}

        <div style={{ flex: 1 }} />

        <Button type="button" variant="ghost" size="sm" onClick={askAi} title={uiText('code.ask.ai.about.this.pdf.e8963b')}>
          <Icon name="Sparkles" size="sm" />
          <span>{uiText('components.ask.ai.5d7b75')}</span>
        </Button>

        <LinkButton variant="ghost" size="sm" href={ctx.assetUrl} download={ctx.descriptor.name} title={uiText('code.download.file.7777aa')}>
          <Icon name="Download" size="sm" />
          <span>{uiText('components.download.aaf7c7')}</span>
        </LinkButton>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          padding: 16,
        }}
      >
        {loading && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              minHeight: 160,
              color: 'var(--lk-fg-3)',
              fontSize: 13,
            }}
          >
            {uiText('code.loading.pdf.30c0da')}
          </div>
        )}

        {error && !loading && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
              height: '100%',
              minHeight: 160,
              color: 'var(--lk-err)',
              fontSize: 13,
              textAlign: 'center',
            }}
          >
            <span>
              {uiText('code.error.loading.pdf.7d5b12')} {error}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => setReloadKey((k) => k + 1)}>
              <Icon name="Refresh" size="sm" />
              <span>{uiText('components.try.again.04fc24')}</span>
            </Button>
          </div>
        )}

        {!loading && !error && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 16,
            }}
          >
            {pageNumbers.map((pageNumber) => (
              <canvas
                key={pageNumber}
                ref={(el) => registerCanvas(pageNumber, el)}
                style={{
                  display: 'block',
                  maxWidth: '100%',
                  background: '#ffffff',
                  border: '1px solid var(--lk-border)',
                  boxShadow: '0 1px 4px rgba(0, 0, 0, 0.15)',
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default PdfViewer;
