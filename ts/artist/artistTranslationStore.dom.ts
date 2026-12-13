// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Render-side translation cache + request queue (design §4.4).
//
// - Local Map keyed `${messageId}:${bodyHash}:${targetLang}` so edits
//   (new body hash) retranslate and re-mounts are instant.
// - In-flight dedupe: concurrent requests for the same key share one
//   promise.
// - Artist content cache first: pending texts are batched into one
//   translate-cache-lookup; only misses call translate.
// - Concurrency cap 4 on translate calls so opening a long conversation
//   does not flood Artist's engines.

import {
  parseTranslateResult,
  type ArtistBridge,
} from './artistBridge.preload.ts';

export type ArtistTranslationOutcome = {
  translated: string;
  engine?: string;
  fromCache: boolean;
};

export type ArtistTranslationRequest = {
  messageId: string;
  text: string;
  sourceLang: string;
  targetLang: string;
  conversationKey: string;
  isGroup: boolean;
};

const MAX_CONCURRENT_TRANSLATE = 4;
const LOOKUP_BATCH_WINDOW_MS = 30;
const LOOKUP_BATCH_MAX = 60;

export function artistBodyHash(text: string): string {
  // FNV-1a over UTF-16 code units; stable within the renderer session,
  // which is all the render cache needs.
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function artistTranslationCacheKey(
  request: ArtistTranslationRequest
): string {
  return `${request.messageId}:${artistBodyHash(request.text)}:${request.targetLang}`;
}

type PendingJob = {
  request: ArtistTranslationRequest;
  cacheKey: string;
  resolve: (outcome: ArtistTranslationOutcome) => void;
  reject: (error: Error) => void;
};

export class ArtistTranslationStore {
  private readonly cache = new Map<string, ArtistTranslationOutcome>();
  private readonly inFlight = new Map<
    string,
    Promise<ArtistTranslationOutcome>
  >();
  private lookupQueue: Array<PendingJob> = [];
  private lookupTimer: number | null = null;
  private translateQueue: Array<PendingJob> = [];
  private activeTranslates = 0;

  constructor(private readonly getBridge: () => ArtistBridge | null) {}

  peek(
    request: ArtistTranslationRequest
  ): ArtistTranslationOutcome | null {
    return this.cache.get(artistTranslationCacheKey(request)) ?? null;
  }

  request(
    request: ArtistTranslationRequest
  ): Promise<ArtistTranslationOutcome> {
    const cacheKey = artistTranslationCacheKey(request);
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return Promise.resolve(cached);
    }
    const existing = this.inFlight.get(cacheKey);
    if (existing) {
      return existing;
    }
    const promise = new Promise<ArtistTranslationOutcome>(
      (resolve, reject) => {
        this.lookupQueue.push({ request, cacheKey, resolve, reject });
        this.scheduleLookup();
      }
    );
    this.inFlight.set(cacheKey, promise);
    void promise
      .catch(() => undefined)
      .finally(() => {
        this.inFlight.delete(cacheKey);
      });
    return promise;
  }

  private scheduleLookup(): void {
    if (this.lookupTimer != null) {
      return;
    }
    this.lookupTimer = window.setTimeout(() => {
      this.lookupTimer = null;
      void this.flushLookup();
    }, LOOKUP_BATCH_WINDOW_MS);
  }

  private async flushLookup(): Promise<void> {
    const jobs = this.lookupQueue.splice(0, LOOKUP_BATCH_MAX);
    if (jobs.length === 0) {
      return;
    }
    if (this.lookupQueue.length > 0) {
      this.scheduleLookup();
    }
    const bridge = this.getBridge();
    if (!bridge) {
      for (const job of jobs) {
        job.reject(new Error('Artist bridge unavailable'));
      }
      return;
    }

    // Group by language pair for one cache-lookup call per pair.
    const byPair = new Map<string, Array<PendingJob>>();
    for (const job of jobs) {
      const pair = `${job.request.sourceLang}->${job.request.targetLang}`;
      const group = byPair.get(pair) ?? [];
      group.push(job);
      byPair.set(pair, group);
    }

    for (const group of byPair.values()) {
      const first = group[0];
      if (!first) {
        continue;
      }
      let hits = new Map<string, string>();
      try {
        const { results } = await bridge.translateCacheLookup({
          texts: group.map(job => job.request.text),
          sourceLang: first.request.sourceLang,
          targetLang: first.request.targetLang,
        });
        hits = new Map(
          results
            .filter(
              (entry): entry is { text: string; translated: string } =>
                typeof entry.translated === 'string' &&
                entry.translated.length > 0
            )
            .map(entry => [entry.text, entry.translated])
        );
      } catch {
        // Cache lookup is an optimization; misses fall through to
        // translate, which surfaces real errors to the block.
        hits = new Map();
      }
      for (const job of group) {
        const hit = hits.get(job.request.text);
        if (hit != null) {
          const outcome: ArtistTranslationOutcome = {
            translated: hit,
            fromCache: true,
          };
          this.cache.set(job.cacheKey, outcome);
          job.resolve(outcome);
        } else {
          this.translateQueue.push(job);
        }
      }
    }
    this.pumpTranslates();
  }

  private pumpTranslates(): void {
    while (
      this.activeTranslates < MAX_CONCURRENT_TRANSLATE &&
      this.translateQueue.length > 0
    ) {
      const job = this.translateQueue.shift();
      if (!job) {
        return;
      }
      this.activeTranslates += 1;
      void this.runTranslate(job).finally(() => {
        this.activeTranslates -= 1;
        this.pumpTranslates();
      });
    }
  }

  private async runTranslate(job: PendingJob): Promise<void> {
    const bridge = this.getBridge();
    if (!bridge) {
      job.reject(new Error('Artist bridge unavailable'));
      return;
    }
    try {
      const raw = await bridge.translate({
        text: job.request.text,
        sourceLang: job.request.sourceLang,
        targetLang: job.request.targetLang,
        conversationKey: job.request.conversationKey,
        isGroup: job.request.isGroup,
        messageId: job.request.messageId,
      });
      const result = parseTranslateResult(raw);
      if (!result || !result.translatedText) {
        throw new Error('translation empty');
      }
      const outcome: ArtistTranslationOutcome = {
        translated: result.translatedText,
        engine: result.engine,
        fromCache: result.fromCache === true,
      };
      this.cache.set(job.cacheKey, outcome);
      job.resolve(outcome);
    } catch (error) {
      job.reject(
        error instanceof Error ? error : new Error('translation failed')
      );
    }
  }
}

export const artistTranslationStore = new ArtistTranslationStore(
  () => window.ArtistSignal?.bridge ?? null
);
