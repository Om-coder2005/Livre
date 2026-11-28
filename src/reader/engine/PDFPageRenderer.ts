import * as pdfjsLib from 'pdfjs-dist';
import {
  PageTextureCache,
  CachedPageTexture,
  PaperAppearanceMode,
  buildPageCacheKey,
} from './PageTextureCache';
import { BookLayoutEngine, PresentationMode } from './BookLayoutEngine';
import { analyzePageContent } from '../spreadRenderer';

let sharedPaperPattern: CanvasPattern | null = null;

function getLaidPaperPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (sharedPaperPattern) return sharedPaperPattern;
  if (typeof document === 'undefined') return null;

  try {
    const patCanvas = document.createElement('canvas');
    patCanvas.width = 160;
    patCanvas.height = 160;
    const pctx = patCanvas.getContext('2d');
    if (!pctx) return null;

    pctx.fillStyle = '#F5EEDF';
    pctx.fillRect(0, 0, 160, 160);

    const imgData = pctx.getImageData(0, 0, 160, 160);
    const d = imgData.data;

    let seed = 12345;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (let y = 0; y < 160; y++) {
      const laidVal = Math.sin((y / 4) * Math.PI * 2) * 1.5;
      for (let x = 0; x < 160; x++) {
        const idx = (y * 160 + x) * 4;
        const n = (nextRand() - 0.5) * 4.5 + laidVal;
        d[idx] = Math.min(255, Math.max(0, d[idx] + n));
        d[idx + 1] = Math.min(255, Math.max(0, d[idx + 1] + n * 0.95));
        d[idx + 2] = Math.min(255, Math.max(0, d[idx + 2] + n * 0.85));
      }
    }

    pctx.putImageData(imgData, 0, 0);
    sharedPaperPattern = ctx.createPattern(patCanvas, 'repeat');
    return sharedPaperPattern;
  } catch {
    return null;
  }
}

function drawWarmPaperGround(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#F5EEDF';
  ctx.fillRect(0, 0, w, h);

  const pattern = getLaidPaperPattern(ctx);
  if (pattern) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  const grad = ctx.createRadialGradient(w * 0.5, h * 0.48, w * 0.1, w * 0.5, h * 0.48, w * 0.78);
  grad.addColorStop(0, 'rgba(255, 252, 245, 0.26)');
  grad.addColorStop(0.68, 'rgba(255, 252, 245, 0.06)');
  grad.addColorStop(1, 'rgba(58, 43, 26, 0.025)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

function liftScannerNoise(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  try {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const minC = Math.min(r, g, b);
      const maxC = Math.max(r, g, b);
      if (minC >= 222 && maxC - minC < 14) {
        d[i] = 255;
        d[i + 1] = 255;
        d[i + 2] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Ignore readback errors
  }
}

export interface PageRenderRequest {
  pageNum: number;
  targetWidth: number;
  dpr: number;
  paperMode: PaperAppearanceMode;
}

const MAX_TEXT_CACHE_ENTRIES = 24;

export class RendererDestroyedError extends Error {
  constructor(message: string = 'PDFPageRenderer has been destroyed') {
    super(message);
    this.name = 'RendererDestroyedError';
  }
}

export function isCancellationOrTeardownError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'RenderingCancelledException' || name === 'RendererDestroyedError';
}

/**
 * Page-level PDF rendering service using the existing PDF.js document.
 * Decouples PDF page rendering and caching from React presentation components.
 */
export class PDFPageRenderer {
  private readonly pdfDoc: pdfjsLib.PDFDocumentProxy;
  private readonly cache: PageTextureCache;
  private pending = new Map<string, Promise<CachedPageTexture>>();
  private activeTasks = new Map<string, pdfjsLib.RenderTask>();
  private textContentCache = new Map<number, any>();
  private generation = 0;
  private activePaperMode: PaperAppearanceMode | null = null;
  private destroyed = false;

  constructor(pdfDoc: pdfjsLib.PDFDocumentProxy, cache?: PageTextureCache) {
    this.pdfDoc = pdfDoc;
    this.cache = cache ?? new PageTextureCache();
  }

  public isDestroyed(): boolean {
    return this.destroyed;
  }

  public getCache(): PageTextureCache {
    return this.cache;
  }

  public getCached(req: PageRenderRequest): CachedPageTexture | undefined {
    if (this.destroyed) return undefined;
    const { key } = buildPageCacheKey(req.pageNum, req.targetWidth, req.dpr, req.paperMode);
    return this.cache.get(key);
  }

  public async renderPage(req: PageRenderRequest): Promise<CachedPageTexture> {
    if (this.destroyed) {
      throw new RendererDestroyedError();
    }

    if (this.activePaperMode === null) {
      this.activePaperMode = req.paperMode;
    }

    const { key, scaleBucket } = buildPageCacheKey(
      req.pageNum,
      req.targetWidth,
      req.dpr,
      req.paperMode
    );

    const cached = this.cache.get(key);
    if (cached) return cached;

    const existingPromise = this.pending.get(key);
    if (existingPromise) return existingPromise;

    const requestGen = this.generation;

    const promise = this.executeRender(key, scaleBucket, req, requestGen)
      .then((texture) => {
        this.pending.delete(key);
        if (!this.destroyed && requestGen === this.generation && req.paperMode === this.activePaperMode) {
          this.cache.set(texture);
        } else {
          texture.canvas.width = 0;
          texture.canvas.height = 0;
        }
        return texture;
      })
      .catch((err) => {
        this.pending.delete(key);
        throw err;
      });

    this.pending.set(key, promise);
    return promise;
  }

  private cacheTextContent(pageNum: number, textContent: any): void {
    if (this.textContentCache.has(pageNum)) {
      this.textContentCache.delete(pageNum);
    }
    this.textContentCache.set(pageNum, textContent);
    if (this.textContentCache.size > MAX_TEXT_CACHE_ENTRIES) {
      const oldestKey = this.textContentCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.textContentCache.delete(oldestKey);
      }
    }
  }

  private async executeRender(
    key: string,
    scaleBucket: number,
    req: PageRenderRequest,
    requestGen: number
  ): Promise<CachedPageTexture> {
    const page = await this.pdfDoc.getPage(req.pageNum);
    if (this.destroyed || requestGen !== this.generation) {
      const cancelErr = new Error('Rendering cancelled');
      cancelErr.name = 'RenderingCancelledException';
      throw cancelErr;
    }

    const baseViewport = page.getViewport({ scale: 1.0 });
    const renderScale = Math.max(0.25, scaleBucket / baseViewport.width);
    const viewport = page.getViewport({ scale: renderScale });

    const pixelW = Math.max(1, Math.round(viewport.width));
    const pixelH = Math.max(1, Math.round(viewport.height));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = pixelW;
    outCanvas.height = pixelH;
    const outCtx = outCanvas.getContext('2d')!;

    try {
      if (req.paperMode === 'printed') {
        const rawCanvas = document.createElement('canvas');
        rawCanvas.width = pixelW;
        rawCanvas.height = pixelH;
        const rawCtx = rawCanvas.getContext('2d')!;

        try {
          const task = page.render({ canvasContext: rawCtx, viewport });
          this.activeTasks.set(key, task);
          try {
            await task.promise;
          } finally {
            this.activeTasks.delete(key);
          }

          drawWarmPaperGround(outCtx, pixelW, pixelH);
          const analysis = analyzePageContent(rawCanvas);
          if (analysis.isScannedOrOffWhite) {
            liftScannerNoise(rawCanvas);
          }

          if (analysis.isDarkBackground || analysis.isPhotoOrSolidHeavy) {
            outCtx.drawImage(rawCanvas, 0, 0);
          } else {
            outCtx.save();
            outCtx.globalCompositeOperation = 'multiply';
            outCtx.drawImage(rawCanvas, 0, 0);
            outCtx.restore();
          }
        } finally {
          rawCanvas.width = 0;
          rawCanvas.height = 0;
        }
      } else {
        outCtx.fillStyle = '#FFFFFF';
        outCtx.fillRect(0, 0, pixelW, pixelH);

        const task = page.render({ canvasContext: outCtx, viewport });
        this.activeTasks.set(key, task);
        try {
          await task.promise;
        } finally {
          this.activeTasks.delete(key);
        }
      }

      let textContent = this.textContentCache.get(req.pageNum) ?? null;
      if (!textContent && !this.destroyed && requestGen === this.generation) {
        try {
          textContent = await page.getTextContent();
          this.cacheTextContent(req.pageNum, textContent);
        } catch {
          textContent = null;
        }
      }

      return {
        key,
        pageNum: req.pageNum,
        width: pixelW,
        height: pixelH,
        scaleBucket,
        paperMode: req.paperMode,
        canvas: outCanvas,
        textContent,
        byteSize: pixelW * pixelH * 4,
      };
    } catch (err) {
      outCanvas.width = 0;
      outCanvas.height = 0;
      throw err;
    } finally {
      if (typeof (page as any).cleanup === 'function') {
        try {
          (page as any).cleanup();
        } catch {
          // Ignore cleanup errors on mock or already-destroyed pages
        }
      }
    }
  }

  /**
   * Prefetches pages around currentPage in priority order:
   * visible -> next spread -> previous spread -> nearby spreads.
   */
  public async prefetchAround(
    currentPage: number,
    mode: PresentationMode,
    targetWidth: number,
    dpr: number,
    paperMode: PaperAppearanceMode
  ): Promise<void> {
    if (this.destroyed) return;
    const { next, prev, nearby } = BookLayoutEngine.getAdjacentPages(
      currentPage,
      this.pdfDoc.numPages,
      mode
    );
    const ordered = [...next, ...prev, ...nearby];

    for (const pageNum of ordered) {
      if (this.destroyed) break;
      const { key } = buildPageCacheKey(pageNum, targetWidth, dpr, paperMode);
      if (this.cache.has(key) || this.pending.has(key)) continue;

      try {
        await this.renderPage({ pageNum, targetWidth, dpr, paperMode });
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException') {
          console.warn(`Prefetch failed for page ${pageNum}:`, err);
        }
      }
    }
  }

  public cancelAllActive(): void {
    for (const task of this.activeTasks.values()) {
      try {
        task.cancel();
      } catch {
        // Ignore cancellation errors
      }
    }
    this.activeTasks.clear();
    this.pending.clear();
  }

  public setPaperMode(mode: PaperAppearanceMode): void {
    if (this.activePaperMode !== mode) {
      this.activePaperMode = mode;
      this.generation++;
      this.cancelAllActive();
      this.cache.invalidatePaperMode(mode);
    }
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.generation++;
    this.cancelAllActive();
    this.cache.clear();
    this.textContentCache.clear();
  }
}
