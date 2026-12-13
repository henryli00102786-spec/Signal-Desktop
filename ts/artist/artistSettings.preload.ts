// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Effective-setting cache for Artist fork renderer code.
// Artist owns settings/notes/caches; the fork keeps only an in-memory cache.
// D2: listener support so preview/guard/translation components react to
// settings-changed pushes without a restart, plus in-flight dedupe so a
// timeline full of message blocks does not stampede the pipe.

import type { ArtistBridge, EffectiveSignalSetting } from './artistBridge.preload.ts';
import { shouldBlockChineseSend } from './sendGuard.std.ts';

export type ArtistSettingsListener = (
  setting: EffectiveSignalSetting
) => void;

export class ArtistSettingsCache {
  private readonly byKey = new Map<string, EffectiveSignalSetting>();
  private readonly pending = new Map<
    string,
    Promise<EffectiveSignalSetting>
  >();
  private readonly listeners = new Set<ArtistSettingsListener>();
  private display: EffectiveSignalSetting['display'] = {
    overlayTextColor: 'auto',
    overlayFontSizePx: 16,
  };

  constructor(private readonly bridge: ArtistBridge) {
    bridge.onSettingsChanged((setting) => this.set(setting));
    bridge.onDisplaySettingsChanged((display) => this.setDisplay(display));
  }

  subscribe(listener: ArtistSettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(setting: EffectiveSignalSetting): void {
    for (const listener of this.listeners) {
      try {
        listener(setting);
      } catch {
        // A broken subscriber must not break settings delivery.
      }
    }
  }

  async get(input: {
    conversationId: string;
    conversationKey?: string;
    label?: string;
    isGroup?: boolean;
  }): Promise<EffectiveSignalSetting> {
    const key = input.conversationKey ?? input.conversationId;
    const cached = this.byKey.get(key);
    if (cached) return cached;
    return this.refresh(input);
  }

  async refresh(input: {
    conversationId: string;
    conversationKey?: string;
    label?: string;
    isGroup?: boolean;
  }): Promise<EffectiveSignalSetting> {
    const key = input.conversationKey ?? input.conversationId;
    const existing = this.pending.get(key);
    if (existing) return existing;
    const promise = this.bridge
      .getConversationSetting(input)
      .then(({ setting }) => {
        this.set(setting);
        return setting;
      })
      .finally(() => {
        this.pending.delete(key);
      });
    this.pending.set(key, promise);
    return promise;
  }

  peek(conversationKey: string): EffectiveSignalSetting | null {
    return this.byKey.get(conversationKey) ?? null;
  }

  set(setting: EffectiveSignalSetting): void {
    this.byKey.set(setting.conversationKey, setting);
    this.setDisplay(setting.display);
    this.notify(setting);
  }

  setDisplay(display: EffectiveSignalSetting['display']): void {
    this.display = display;
    this.applyDisplayVars();
  }

  applyDisplayVars(root: { style: { setProperty: (name: string, value: string) => void } } = document.documentElement): void {
    const color = this.display.overlayTextColor === 'auto' ? 'currentColor' : this.display.overlayTextColor;
    root.style.setProperty('--artist-translation-color', color);
    root.style.setProperty('--artist-translation-font-size', `${this.display.overlayFontSizePx}px`);
  }

  shouldAutoTranslate(setting: EffectiveSignalSetting): boolean {
    return setting.receiveEnabled && setting.realtimeTranslate && (!setting.isGroup || setting.groupAutoTranslate);
  }

  shouldBlockChineseSend(setting: EffectiveSignalSetting, text: string): boolean {
    return shouldBlockChineseSend(setting, text);
  }
}
