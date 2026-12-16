import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { WebContents } from 'electron';
import { ensureCdpDomain, sendCdpCommand } from './work-browser-cdp';
import { buildWorkBrowserSnapshot, hideRefAnnotationOverlay, showRefAnnotationOverlay } from './work-browser-snapshot';
import { recordTabSnapshot } from './work-browser-tab-state';

export type WorkBrowserImageFormat = 'png' | 'jpeg' | 'webp';

export type WorkBrowserScreenshotOptions = {
  tabId?: string;
  fullPage?: boolean;
  selector?: string;
  ref?: string;
  annotate?: boolean;
  format?: WorkBrowserImageFormat;
  quality?: number;
  maxWidth?: number;
  savePath?: string;
};

export type WorkBrowserScreenshotResult = {
  screenshotId: string;
  mimeType: string;
  dataUrl: string;
  width?: number;
  height?: number;
  fullPage: boolean;
  annotated: boolean;
  savedPath?: string;
  generation?: string;
  refs?: string[];
  treeSummary?: string;
};

export type WorkBrowserScreenshotDiffOptions = {
  baselineId?: string;
  baselinePath?: string;
  currentId?: string;
  tabId?: string;
  fullPage?: boolean;
  threshold?: number;
  savePath?: string;
};

export type WorkBrowserPrintPdfOptions = {
  landscape?: boolean;
  printBackground?: boolean;
  scale?: number;
  pageRanges?: string;
  preferCSSPageSize?: boolean;
  savePath?: string;
};

type CachedScreenshot = {
  screenshotId: string;
  projectId: string;
  mimeType: string;
  buffer: Buffer;
  width?: number;
  height?: number;
  createdAt: number;
};

const MAX_CACHED_SCREENSHOTS_PER_PROJECT = 20;
const screenshotCacheByProject = new Map<string, CachedScreenshot[]>();

function cacheScreenshot(entry: CachedScreenshot): void {
  const list = screenshotCacheByProject.get(entry.projectId) ?? [];
  list.unshift(entry);
  if (list.length > MAX_CACHED_SCREENSHOTS_PER_PROJECT) list.length = MAX_CACHED_SCREENSHOTS_PER_PROJECT;
  screenshotCacheByProject.set(entry.projectId, list);
}

export function getCachedScreenshot(projectId: string, screenshotId: string): CachedScreenshot | null {
  return screenshotCacheByProject.get(projectId)?.find((item) => item.screenshotId === screenshotId) ?? null;
}

export function clearCachedScreenshots(projectId: string): void {
  screenshotCacheByProject.delete(projectId);
}

function mimeTypeForFormat(format: WorkBrowserImageFormat): string {
  if (format === 'jpeg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
  return 'image/png';
}

function resizeElectronImageBuffer(
  buffer: Buffer,
  format: WorkBrowserImageFormat,
  quality: number,
  maxWidth?: number,
): { buffer: Buffer; width?: number; height?: number } {
  try {
    const { nativeImage } = require('electron') as typeof import('electron');
    if (!nativeImage || typeof nativeImage.createFromBuffer !== 'function') return { buffer };
    let img = nativeImage.createFromBuffer(buffer);
    if (img.isEmpty()) return { buffer };
    let size = img.getSize();
    if (maxWidth && maxWidth > 0 && size.width > maxWidth) {
      img = img.resize({ width: Math.trunc(maxWidth), quality: 'good' });
      size = img.getSize();
      const encoded = format === 'jpeg' ? img.toJPEG(quality) : img.toPNG();
      return { buffer: encoded, width: size.width, height: size.height };
    }
    return { buffer, width: size.width, height: size.height };
  } catch {
    return { buffer };
  }
}

async function resolveClipRect(wc: WebContents, ref?: string, selector?: string): Promise<{ x: number; y: number; width: number; height: number } | null> {
  if (!ref && !selector) return null;
  const result = (await wc.executeJavaScript(
    `(() => {
      const ref = ${JSON.stringify(ref ?? '')};
      const selector = ${JSON.stringify(selector ?? '')};
      const el = ref ? window.__lilkaSnapshotRefs?.get(ref) : document.querySelector(selector);
      if (!el || !el.isConnected) return { error: ref ? 'stale_ref' : 'element_not_found' };
      el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return { error: 'target_not_visible' };
      return {
        x: Math.max(0, rect.left + window.scrollX),
        y: Math.max(0, rect.top + window.scrollY),
        width: rect.width,
        height: rect.height,
      };
    })()`,
    true,
  )) as { error?: string; x?: number; y?: number; width?: number; height?: number };

  if (result.error === 'stale_ref') throw Object.assign(new Error('stale_ref: Take a new snapshot before screenshotting ref'), { code: 'stale_ref' });
  if (result.error === 'element_not_found') throw Object.assign(new Error(`Selector not found: ${selector}`), { code: 'element_not_found' });
  if (result.error === 'target_not_visible') throw Object.assign(new Error('Target element has zero size'), { code: 'target_not_visible' });
  if (typeof result.x === 'number' && typeof result.y === 'number' && typeof result.width === 'number' && typeof result.height === 'number') {
    return { x: result.x, y: result.y, width: result.width, height: result.height };
  }
  return null;
}

export async function captureWorkBrowserScreenshot(
  wc: WebContents,
  projectId: string,
  tabId: string,
  options: WorkBrowserScreenshotOptions = {},
): Promise<WorkBrowserScreenshotResult> {
  const format: WorkBrowserImageFormat = options.format === 'jpeg' || options.format === 'webp' ? options.format : 'png';
  const quality = Math.max(10, Math.min(100, Math.trunc(options.quality ?? 85) || 85));
  const fullPage = options.fullPage === true;
  const annotate = options.annotate === true;

  let snapshotInfo: { generation: string; refs: string[]; treeSummary: string } | undefined;
  if (annotate) {
    const snap = await buildWorkBrowserSnapshot(wc, { interactive: true, maxNodes: 200 });
    recordTabSnapshot(projectId, tabId, {
      generation: snap.generation,
      tree: snap.tree,
      url: snap.url,
      refsMeta: snap.refsMeta,
    });
    snapshotInfo = {
      generation: snap.generation,
      refs: snap.refs,
      treeSummary: snap.tree.split('\n').slice(0, 80).join('\n'),
    };
    await showRefAnnotationOverlay(wc);
  }

  try {
    const clip = await resolveClipRect(wc, options.ref, options.selector);
    let rawBuffer: Buffer | null = null;
    let effectiveFormat: WorkBrowserImageFormat = format;

    const cdpOk = (fullPage || clip !== null || format !== 'png') && (await ensureCdpDomain(wc, 'Page'));
    if (cdpOk) {
      try {
        const params: Record<string, unknown> = {
          format,
          ...(format !== 'png' ? { quality } : {}),
          ...(fullPage ? { captureBeyondViewport: true } : {}),
          ...(clip ? { clip: { ...clip, scale: 1 }, captureBeyondViewport: true } : {}),
        };
        const captured = await sendCdpCommand<{ data?: string }>(wc, 'Page.captureScreenshot', params);
        if (typeof captured?.data === 'string' && captured.data.length > 0) {
          rawBuffer = Buffer.from(captured.data, 'base64');
        }
      } catch {
        /* fallback to wc.capturePage() */
      }
    }

    if (!rawBuffer) {
      const image = await wc.capturePage();
      effectiveFormat = format === 'jpeg' ? 'jpeg' : 'png';
      rawBuffer = effectiveFormat === 'jpeg' ? image.toJPEG(quality) : image.toPNG();
    }

    const resized = resizeElectronImageBuffer(rawBuffer, effectiveFormat, quality, options.maxWidth);
    const mimeType = mimeTypeForFormat(effectiveFormat);
    const dataUrl = `data:${mimeType};base64,${resized.buffer.toString('base64')}`;
    const screenshotId = `shot-${randomUUID().slice(0, 12)}`;

    cacheScreenshot({
      screenshotId,
      projectId,
      mimeType,
      buffer: resized.buffer,
      width: resized.width,
      height: resized.height,
      createdAt: Date.now(),
    });

    let savedPath: string | undefined;
    if (options.savePath?.trim()) {
      const targetPath = options.savePath.trim();
      mkdirSync(dirname(targetPath), { recursive: true });
      writeFileSync(targetPath, resized.buffer);
      savedPath = targetPath;
    }

    return {
      screenshotId,
      mimeType,
      dataUrl,
      ...(resized.width !== undefined ? { width: resized.width } : {}),
      ...(resized.height !== undefined ? { height: resized.height } : {}),
      fullPage,
      annotated: annotate,
      ...(savedPath ? { savedPath } : {}),
      ...(snapshotInfo ? snapshotInfo : {}),
    };
  } finally {
    if (annotate) {
      await hideRefAnnotationOverlay(wc).catch(() => undefined);
    }
  }
}

/** Pure pixel-by-pixel RGBA/BGRA diff computation; shared by runtime & deterministic unit tests. */
export function computeRgbaBitmapDiff(
  baseline: Uint8Array,
  current: Uint8Array,
  width: number,
  height: number,
  threshold = 24,
): { changedPixels: number; totalPixels: number; changedPercent: number; diffBitmap: Buffer } {
  const totalPixels = Math.max(1, width * height);
  const diffBitmap = Buffer.alloc(width * height * 4);
  let changedPixels = 0;

  for (let i = 0; i < width * height * 4; i += 4) {
    const db = Math.abs((baseline[i] ?? 0) - (current[i] ?? 0));
    const dg = Math.abs((baseline[i + 1] ?? 0) - (current[i + 1] ?? 0));
    const dr = Math.abs((baseline[i + 2] ?? 0) - (current[i + 2] ?? 0));
    const da = Math.abs((baseline[i + 3] ?? 255) - (current[i + 3] ?? 255));
    const delta = Math.max(db, dg, dr, da);
    if (delta > threshold) {
      changedPixels += 1;
      // Vivid magenta highlight in BGRA layout (B=220, G=38, R=244, A=255)
      diffBitmap[i] = 220;
      diffBitmap[i + 1] = 38;
      diffBitmap[i + 2] = 244;
      diffBitmap[i + 3] = 255;
    } else {
      // Dimmed original pixel for visual context
      diffBitmap[i] = Math.round((current[i] ?? 0) * 0.35 + 160);
      diffBitmap[i + 1] = Math.round((current[i + 1] ?? 0) * 0.35 + 160);
      diffBitmap[i + 2] = Math.round((current[i + 2] ?? 0) * 0.35 + 160);
      diffBitmap[i + 3] = 255;
    }
  }

  return {
    changedPixels,
    totalPixels,
    changedPercent: Number(((changedPixels / totalPixels) * 100).toFixed(3)),
    diffBitmap,
  };
}

export async function diffWorkBrowserScreenshots(
  wc: WebContents | null,
  projectId: string,
  tabId: string,
  options: WorkBrowserScreenshotDiffOptions = {},
): Promise<Record<string, unknown>> {
  let baselineBuffer: Buffer | null = null;
  if (options.baselineId) {
    baselineBuffer = getCachedScreenshot(projectId, options.baselineId)?.buffer ?? null;
  } else if (options.baselinePath && existsSync(options.baselinePath)) {
    baselineBuffer = readFileSync(options.baselinePath);
  }
  if (!baselineBuffer) {
    throw Object.assign(new Error('Baseline screenshot not found. Pass a valid baselineId or baselinePath.'), { code: 'execution_failed' });
  }

  let currentBuffer: Buffer | null = null;
  let currentScreenshotId: string | undefined = options.currentId;
  if (options.currentId) {
    currentBuffer = getCachedScreenshot(projectId, options.currentId)?.buffer ?? null;
  } else if (wc) {
    const fresh = await captureWorkBrowserScreenshot(wc, projectId, tabId, { fullPage: options.fullPage, format: 'png' });
    currentScreenshotId = fresh.screenshotId;
    currentBuffer = getCachedScreenshot(projectId, fresh.screenshotId)?.buffer ?? null;
  }
  if (!currentBuffer) {
    throw Object.assign(new Error('Current screenshot could not be obtained for diff.'), { code: 'execution_failed' });
  }

  const { nativeImage } = require('electron') as typeof import('electron');
  const baseImg = nativeImage.createFromBuffer(baselineBuffer);
  const currImg = nativeImage.createFromBuffer(currentBuffer);
  const baseSize = baseImg.getSize();
  const currSize = currImg.getSize();
  const dimensionsMatch = baseSize.width === currSize.width && baseSize.height === currSize.height;

  const targetWidth = Math.min(baseSize.width, currSize.width);
  const targetHeight = Math.min(baseSize.height, currSize.height);
  if (targetWidth <= 0 || targetHeight <= 0) {
    throw Object.assign(new Error('Invalid screenshot dimensions for visual diff'), { code: 'execution_failed' });
  }

  const alignedBase = dimensionsMatch ? baseImg : baseImg.crop({ x: 0, y: 0, width: targetWidth, height: targetHeight });
  const alignedCurr = dimensionsMatch ? currImg : currImg.crop({ x: 0, y: 0, width: targetWidth, height: targetHeight });
  const threshold = Math.max(0, Math.min(255, Math.trunc(options.threshold ?? 24)));
  const diff = computeRgbaBitmapDiff(alignedBase.toBitmap(), alignedCurr.toBitmap(), targetWidth, targetHeight, threshold);
  const diffPng = nativeImage.createFromBitmap(diff.diffBitmap, { width: targetWidth, height: targetHeight }).toPNG();

  let savedPath: string | undefined;
  if (options.savePath?.trim()) {
    mkdirSync(dirname(options.savePath.trim()), { recursive: true });
    writeFileSync(options.savePath.trim(), diffPng);
    savedPath = options.savePath.trim();
  }

  return {
    baselineId: options.baselineId,
    currentId: currentScreenshotId,
    dimensionsMatch,
    baselineDimensions: baseSize,
    currentDimensions: currSize,
    comparedDimensions: { width: targetWidth, height: targetHeight },
    changedPixels: diff.changedPixels,
    totalPixels: diff.totalPixels,
    changedPercent: diff.changedPercent,
    mimeType: 'image/png',
    dataUrl: `data:image/png;base64,${diffPng.toString('base64')}`,
    ...(savedPath ? { savedPath } : {}),
  };
}

export async function printWorkBrowserPdf(wc: WebContents, options: WorkBrowserPrintPdfOptions = {}): Promise<Record<string, unknown>> {
  const landscape = options.landscape === true;
  const printBackground = options.printBackground !== false;
  const scale = typeof options.scale === 'number' && Number.isFinite(options.scale) ? Math.max(0.1, Math.min(2, options.scale)) : 1;

  let pdfBuffer: Buffer;
  if (typeof wc.printToPDF === 'function') {
    pdfBuffer = await wc.printToPDF({
      landscape,
      printBackground,
      scale,
      preferCSSPageSize: options.preferCSSPageSize === true,
      ...(options.pageRanges ? { pageRanges: options.pageRanges } : {}),
    });
  } else if (await ensureCdpDomain(wc, 'Page')) {
    const result = await sendCdpCommand<{ data?: string }>(wc, 'Page.printToPDF', {
      landscape,
      printBackground,
      scale,
      preferCSSPageSize: options.preferCSSPageSize === true,
      ...(options.pageRanges ? { pageRanges: options.pageRanges } : {}),
    });
    if (!result?.data) throw Object.assign(new Error('CDP Page.printToPDF returned empty data'), { code: 'execution_failed' });
    pdfBuffer = Buffer.from(result.data, 'base64');
  } else {
    throw Object.assign(new Error('PDF generation is unavailable in this runtime'), { code: 'execution_failed' });
  }

  let savedPath: string | undefined;
  if (options.savePath?.trim()) {
    mkdirSync(dirname(options.savePath.trim()), { recursive: true });
    writeFileSync(options.savePath.trim(), pdfBuffer);
    savedPath = options.savePath.trim();
  }

  const MaxInlinePdfBytes = 512 * 1024;
  return {
    url: typeof wc.getURL === 'function' ? wc.getURL() : '',
    mimeType: 'application/pdf',
    byteLength: pdfBuffer.length,
    ...(savedPath ? { savedPath } : {}),
    ...(!savedPath && pdfBuffer.length <= MaxInlinePdfBytes ? { base64: pdfBuffer.toString('base64') } : {}),
    ...(!savedPath && pdfBuffer.length > MaxInlinePdfBytes
      ? { truncated: true, hint: 'PDF exceeds 512KB inline cap; pass savePath to write it to the project workspace.' }
      : {}),
  };
}
