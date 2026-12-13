// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Preload bridge exposed to Artist renderer code in the fork.
// Manual-send invariant: none of these methods sends a Signal message.

export interface EffectiveSignalSetting {
  conversationKey: string;
  isGroup: boolean;
  receiveEnabled: boolean;
  receiveSource: string;
  receiveTarget: string;
  sendSource: string;
  sendTarget: string;
  previewEnabled: boolean;
  realtimeTranslate: boolean;
  blockChineseSend: boolean;
  groupAutoTranslate: boolean;
  display: {
    overlayTextColor: string;
    overlayFontSizePx: number;
  };
}

export interface ArtistBridge {
  getConversationSetting: (input: {
    conversationId: string;
    conversationKey?: string;
    label?: string;
    isGroup?: boolean;
  }) => Promise<{ setting: EffectiveSignalSetting }>;
  translate: (input: {
    text: string;
    sourceLang: string;
    targetLang: string;
    conversationKey?: string;
    isGroup?: boolean;
    preview?: boolean;
  }) => Promise<{ result: unknown }>;
  translateCacheLookup: (input: {
    texts: string[];
    sourceLang: string;
    targetLang: string;
  }) => Promise<{ results: Array<{ text: string; translated: string | null }> }>;
  translateStreamStart: (input: {
    streamId: string;
    text: string;
    sourceLang: string;
    targetLang: string;
    conversationKey?: string;
    isGroup?: boolean;
  }) => Promise<{ ok: boolean }>;
  translateStreamAbort: (streamId: string) => Promise<{ ok: boolean }>;
  voiceTranscribe: (input: {
    conversationKey: string;
    messageId: string;
    audioBase64: string;
    sourceLang: string;
    targetLang: string;
    isGroup?: boolean;
  }) => Promise<{ result: unknown }>;
  voiceTranscriptGet: (input: {
    conversationKey: string;
    messageId: string;
    isGroup?: boolean;
  }) => Promise<{ result: unknown }>;
  reportError: (message: string) => Promise<{ ok: boolean }>;
  onSettingsChanged: (callback: (setting: EffectiveSignalSetting) => void) => void;
  onDisplaySettingsChanged: (callback: (display: EffectiveSignalSetting['display']) => void) => void;
  onTranslateDelta: (callback: (delta: unknown) => void) => void;
  onLockState: (callback: (locked: boolean) => void) => void;
}

export interface ArtistIpcRendererLike {
  invoke: (channel: string, params?: unknown) => Promise<unknown>;
  on: (channel: string, listener: (event: unknown, params: unknown) => void) => void;
}

const CHANNELS = {
  getConversationSetting: 'artist:get-conversation-setting',
  translate: 'artist:translate',
  translateCacheLookup: 'artist:translate-cache-lookup',
  translateStreamStart: 'artist:translate-stream-start',
  translateStreamAbort: 'artist:translate-stream-abort',
  voiceTranscribe: 'artist:voice-transcribe',
  voiceTranscriptGet: 'artist:voice-transcript-get',
  reportError: 'artist:report-error',
  settingsChanged: 'artist:settings-changed',
  displaySettingsChanged: 'artist:display-settings-changed',
  translateDelta: 'artist:translate-delta',
  lockState: 'artist:lock-state',
} as const;

export function createArtistBridge(ipcRenderer: ArtistIpcRendererLike): ArtistBridge {
  return {
    getConversationSetting: async (input) =>
      ipcRenderer.invoke(CHANNELS.getConversationSetting, input) as Promise<{ setting: EffectiveSignalSetting }>,
    translate: async (input) => ipcRenderer.invoke(CHANNELS.translate, input) as Promise<{ result: unknown }>,
    translateCacheLookup: async (input) =>
      ipcRenderer.invoke(CHANNELS.translateCacheLookup, input) as Promise<{ results: Array<{ text: string; translated: string | null }> }>,
    translateStreamStart: async (input) =>
      ipcRenderer.invoke(CHANNELS.translateStreamStart, input) as Promise<{ ok: boolean }>,
    translateStreamAbort: async (streamId) =>
      ipcRenderer.invoke(CHANNELS.translateStreamAbort, { streamId }) as Promise<{ ok: boolean }>,
    voiceTranscribe: async (input) => ipcRenderer.invoke(CHANNELS.voiceTranscribe, input) as Promise<{ result: unknown }>,
    voiceTranscriptGet: async (input) =>
      ipcRenderer.invoke(CHANNELS.voiceTranscriptGet, input) as Promise<{ result: unknown }>,
    reportError: async (message) => ipcRenderer.invoke(CHANNELS.reportError, { message }) as Promise<{ ok: boolean }>,
    onSettingsChanged: (callback) => {
      ipcRenderer.on(CHANNELS.settingsChanged, (_event, params) => {
        const setting = (params as { setting?: EffectiveSignalSetting } | null)?.setting;
        if (setting) callback(setting);
      });
    },
    onDisplaySettingsChanged: (callback) => {
      ipcRenderer.on(CHANNELS.displaySettingsChanged, (_event, params) => {
        const display = (params as { display?: EffectiveSignalSetting['display'] } | null)?.display;
        if (display) callback(display);
      });
    },
    onTranslateDelta: (callback) => {
      ipcRenderer.on(CHANNELS.translateDelta, (_event, params) => callback(params));
    },
    onLockState: (callback) => {
      ipcRenderer.on(CHANNELS.lockState, (_event, params) => {
        callback(Boolean((params as { locked?: unknown } | null)?.locked));
      });
    },
  };
}
