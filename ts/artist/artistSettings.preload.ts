// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Effective-setting cache for Artist fork renderer code.
// Artist owns settings/notes/caches; the fork keeps only an in-memory cache.

import type { ArtistBridge, EffectiveSignalSetting } from './artistBridge.preload.ts';

export class ArtistSettingsCache {
  private readonly byKey = new Map<string, EffectiveSignalSetting>();
  private display: EffectiveSignalSetting['display'] = {
    overlayTextColor: 'auto',
    overlayFontSizePx: 16,
  };

  constructor(private readonly bridge: ArtistBridge) {
    bridge.onSettingsChanged((setting) => this.set(setting));
    bridge.onDisplaySettingsChanged((display) => this.setDisplay(display));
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
    const { setting } = await this.bridge.getConversationSetting(input);
    this.set(setting);
    return setting;
  }

  peek(conversationKey: string): EffectiveSignalSetting | null {
    return this.byKey.get(conversationKey) ?? null;
  }

  set(setting: EffectiveSignalSetting): void {
    this.byKey.set(setting.conversationKey, setting);
    this.setDisplay(setting.display);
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
    if (!setting.blockChineseSend) return false;
    if (setting.sendTarget === 'zh-Hans' || setting.sendTarget === 'zh-Hant' || setting.sendTarget === 'yue') return false;
    return /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(text);
  }
}
