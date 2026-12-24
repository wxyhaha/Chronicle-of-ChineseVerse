import type { HistoricalNode } from '../types/poetic';

export const ASSET_CACHE_NAME = 'poetic-china-assets-v1';

export interface AssetProgress {
  loaded: number;
  total: number;
}

function dedupeUrls(urls: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const url of urls) {
    if (!url || seen.has(url)) continue;
    seen.add(url);
    result.push(url);
  }
  return result;
}

export function collectSceneImageUrls(nodes: Pick<HistoricalNode, 'backgroundImageUrl'>[]): string[] {
  return dedupeUrls(nodes.map((node) => node.backgroundImageUrl));
}

export function collectNodeAssetUrls(
  node: Pick<HistoricalNode, 'backgroundImageUrl' | 'narrativeAudioUrl' | 'poems'>,
): string[] {
  return dedupeUrls([
    node.backgroundImageUrl,
    node.narrativeAudioUrl,
    ...node.poems.flatMap((poem) => [poem.audioUrl, poem.backgroundImageUrl]),
  ]);
}

export function collectAllAssetUrls(
  nodes: Array<Pick<HistoricalNode, 'backgroundImageUrl' | 'narrativeAudioUrl' | 'poems'>>,
): string[] {
  const urls: Array<string | undefined> = [];
  for (const node of nodes) {
    urls.push(node.backgroundImageUrl);
    urls.push(node.narrativeAudioUrl);
    for (const poem of node.poems) {
      urls.push(poem.audioUrl);
      urls.push(poem.backgroundImageUrl);
    }
  }
  return dedupeUrls(urls);
}

function toAbsoluteUrl(url: string): string {
  if (typeof window === 'undefined') return url;
  try {
    return new URL(url, window.location.href).href;
  } catch {
    return url;
  }
}

export function registerAssetServiceWorker(): void {
  if (
    !import.meta.env.PROD ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return;
  }
  const swUrl = `${import.meta.env.BASE_URL}sw.js`;
  navigator.serviceWorker.register(swUrl, { scope: import.meta.env.BASE_URL }).catch(() => {
    // Gracefully ignore SW registration failures (e.g. privacy mode / unsupported host)
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export class AssetPreloader {
  private readonly cachedUrls = new Set<string>();
  private readonly inFlight = new Map<string, Promise<boolean>>();
  private cacheInstance: Cache | null = null;
  private supported = false;
  private initialized = false;
  private foregroundActiveCount = 0;
  private backgroundRunning = false;

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    if (typeof window === 'undefined' || !('caches' in window)) {
      this.supported = false;
      return;
    }
    try {
      const cache = await window.caches.open(ASSET_CACHE_NAME);
      this.cacheInstance = cache;
      this.supported = true;
      const keys = await cache.keys();
      for (const req of keys) {
        this.cachedUrls.add(req.url);
      }
    } catch {
      this.supported = false;
      this.cacheInstance = null;
    }
  }

  isSupported(): boolean {
    return this.supported && this.cacheInstance !== null;
  }

  areUrlsCached(urls: string[]): boolean {
    if (!this.isSupported()) return true;
    for (const raw of urls) {
      if (!raw) continue;
      if (!this.cachedUrls.has(toAbsoluteUrl(raw))) {
        return false;
      }
    }
    return true;
  }

  private async fetchAndCache(rawUrl: string): Promise<boolean> {
    const absUrl = toAbsoluteUrl(rawUrl);
    if (this.cachedUrls.has(absUrl)) return true;

    const existing = this.inFlight.get(absUrl);
    if (existing) return existing;

    const task = (async (): Promise<boolean> => {
      try {
        const resp = await fetch(absUrl, { credentials: 'same-origin' });
        if (!resp.ok) return false;
        if (this.cacheInstance) {
          await this.cacheInstance.put(absUrl, resp.clone());
        }
        this.cachedUrls.add(absUrl);
        return true;
      } catch {
        return false;
      } finally {
        this.inFlight.delete(absUrl);
      }
    })();

    this.inFlight.set(absUrl, task);
    return task;
  }

  async ensureAssetsLoaded(
    urls: string[],
    onProgress?: (progress: AssetProgress) => void,
    concurrency = 4,
  ): Promise<void> {
    const unique = dedupeUrls(urls);
    const total = unique.length;
    if (total === 0 || !this.isSupported()) {
      onProgress?.({ loaded: total, total });
      return;
    }

    const pending: string[] = [];
    let loaded = 0;
    for (const url of unique) {
      if (this.cachedUrls.has(toAbsoluteUrl(url))) {
        loaded += 1;
      } else {
        pending.push(url);
      }
    }

    onProgress?.({ loaded, total });
    if (pending.length === 0) return;

    this.foregroundActiveCount += 1;
    let cursor = 0;

    try {
      const workerCount = Math.max(1, Math.min(concurrency, pending.length));
      const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < pending.length) {
          const idx = cursor++;
          const url = pending[idx];
          await this.fetchAndCache(url);
          loaded += 1;
          onProgress?.({ loaded, total });
        }
      });
      await Promise.all(workers);
    } finally {
      this.foregroundActiveCount = Math.max(0, this.foregroundActiveCount - 1);
    }
  }

  startBackgroundCaching(
    allUrls: string[],
    onProgress?: (progress: AssetProgress) => void,
    concurrency = 2,
  ): void {
    if (this.backgroundRunning || !this.isSupported()) return;
    const unique = dedupeUrls(allUrls);
    const total = unique.length;
    if (total === 0) return;

    this.backgroundRunning = true;
    let cursor = 0;
    let loaded = unique.filter((u) => this.cachedUrls.has(toAbsoluteUrl(u))).length;
    onProgress?.({ loaded, total });

    const pending = unique.filter((u) => !this.cachedUrls.has(toAbsoluteUrl(u)));
    if (pending.length === 0) {
      this.backgroundRunning = false;
      return;
    }

    const workerCount = Math.max(1, Math.min(concurrency, pending.length));
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < pending.length) {
        while (this.foregroundActiveCount > 0) {
          await sleep(250);
        }
        const idx = cursor++;
        if (idx >= pending.length) break;
        const url = pending[idx];
        const absUrl = toAbsoluteUrl(url);
        if (this.cachedUrls.has(absUrl)) continue;
        await this.fetchAndCache(url);
        loaded += 1;
        onProgress?.({ loaded: Math.min(total, loaded), total });
      }
    });

    void Promise.all(workers).finally(() => {
      this.backgroundRunning = false;
    });
  }
}

export const assetPreloader = new AssetPreloader();
