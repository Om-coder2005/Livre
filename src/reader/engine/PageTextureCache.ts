export type PaperAppearanceMode = 'faithful' | 'printed';

export interface CachedPageTexture {
  key: string;
  pageNum: number;
  width: number;
  height: number;
  scaleBucket: number;
  paperMode: PaperAppearanceMode;
  canvas: HTMLCanvasElement;
  textContent: any | null;
  byteSize: number;
}

export interface PageTextureCacheOptions {
  maxEntries?: number;
  maxBytes?: number;
}

const DEFAULT_MAX_ENTRIES = 16;
const DEFAULT_MAX_BYTES = 96 * 1024 * 1024; // 96 MB pixel buffer budget

/**
 * Quantizes a CSS/pixel dimension or scale into a stable cache bucket
 * so minor 1–2px container jitters do not trigger unnecessary PDF re-renders.
 */
export function buildPageCacheKey(
  pageNum: number,
  targetWidth: number,
  dpr: number,
  paperMode: PaperAppearanceMode
): { key: string; scaleBucket: number } {
  const pixelWidth = Math.round((targetWidth * dpr) / 24) * 24;
  return {
    key: `${pageNum}:${pixelWidth}:${paperMode}`,
    scaleBucket: pixelWidth,
  };
}

/**
 * Bounded, memory-aware LRU cache for individual rendered PDF page textures.
 * Explicitly zeroes evicted HTMLCanvasElements to release GPU/RAM backing stores.
 */
export class PageTextureCache {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private map = new Map<string, CachedPageTexture>();
  private totalBytes = 0;

  constructor(options: PageTextureCacheOptions = {}) {
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  }

  public get(key: string): CachedPageTexture | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;

    // Promote to most-recently-used
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  public has(key: string): boolean {
    return this.map.has(key);
  }

  public set(entry: CachedPageTexture): void {
    const existing = this.map.get(entry.key);
    if (existing) {
      this.totalBytes -= existing.byteSize;
      if (existing.canvas !== entry.canvas) {
        this.releaseCanvas(existing.canvas);
      }
      this.map.delete(entry.key);
    }

    this.map.set(entry.key, entry);
    this.totalBytes += entry.byteSize;

    this.evictIfNeeded();
  }

  /**
   * Removes all entries matching a different paperMode without discarding
   * unrelated entries, or clears everything when mode changes.
   */
  public invalidatePaperMode(activeMode: PaperAppearanceMode): void {
    for (const [key, entry] of this.map.entries()) {
      if (entry.paperMode !== activeMode) {
        this.totalBytes -= entry.byteSize;
        this.releaseCanvas(entry.canvas);
        this.map.delete(key);
      }
    }
  }

  public get size(): number {
    return this.map.size;
  }

  public get currentBytes(): number {
    return this.totalBytes;
  }

  public clear(): void {
    for (const entry of this.map.values()) {
      this.releaseCanvas(entry.canvas);
    }
    this.map.clear();
    this.totalBytes = 0;
  }

  private evictIfNeeded(): void {
    while (
      this.map.size > 1 &&
      (this.map.size > this.maxEntries || this.totalBytes > this.maxBytes)
    ) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.map.get(oldestKey);
      if (oldest) {
        this.totalBytes -= oldest.byteSize;
        this.releaseCanvas(oldest.canvas);
      }
      this.map.delete(oldestKey);
    }
  }

  private releaseCanvas(canvas: HTMLCanvasElement): void {
    try {
      canvas.width = 0;
      canvas.height = 0;
    } catch {
      // Ignore in non-DOM test environments
    }
  }
}
