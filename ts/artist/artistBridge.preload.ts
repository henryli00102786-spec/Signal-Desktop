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
  // Added by Artist-side D2; optional so older Artist builds still work
  // (absent = no fork-side stripping; Artist already strips pre-translate).
  punctuation?: {
    strip: boolean;
    list: string | Array<string>;
  };
}

export interface ArtistTranslateResult {
  translatedText: string;
  detectedSourceLang?: string;
  fromCache?: boolean;
  engine?: string;
  model?: string;
}

export interface ArtistVoiceResult {
  ok: boolean;
  transcript?: string;
  translated?: string;
  detectedLanguage?: string;
  model?: string;
  engine?: string;
  error?: string;
  detail?: string;
}

export interface ArtistVoiceTranscriptEntry {
  transcript: string;
  translated: string;
  model?: string;
  detectedLanguage?: string;
  targetLang?: string;
  updatedAt?: number;
}

export interface ArtistTranslateDelta {
  streamId: string;
  delta?: string;
  done: boolean;
  error?: string;
  ttftMs?: number;
  engine?: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

// Artist returns pipe results as { result: ... }; be liberal about one
// extra layer of wrapping so a contract tweak on either side degrades
// to a visible translation error instead of a crash.
function unwrapResult(raw: unknown): unknown {
  const record = asRecord(raw);
  if ('result' in record) {
    return record.result;
  }
  return raw;
}

export function parseTranslateResult(
  raw: unknown
): ArtistTranslateResult | null {
  const result = asRecord(unwrapResult(raw));
  const translatedText = asString(result.translatedText);
  if (translatedText == null) {
    return null;
  }
  return {
    translatedText,
    detectedSourceLang: asString(result.detectedSourceLang),
    fromCache: result.fromCache === true,
    engine: asString(result.engine),
    model: asString(result.model),
  };
}

export function parseVoiceResult(raw: unknown): ArtistVoiceResult {
  const result = asRecord(unwrapResult(raw));
  return {
    ok: result.ok === true,
    transcript: asString(result.transcript),
    translated: asString(result.translated),
    detectedLanguage: asString(result.detectedLanguage),
    model: asString(result.model),
    engine: asString(result.engine),
    error: asString(result.error),
    detail: asString(result.detail),
  };
}

export function parseVoiceTranscriptEntry(
  raw: unknown
): ArtistVoiceTranscriptEntry | null {
  const unwrapped = unwrapResult(raw);
  const entry = asRecord(
    asRecord(unwrapped).entry ?? unwrapped
  );
  const transcript = asString(entry.transcript);
  const translated = asString(entry.translated) ?? asString(entry.translation);
  if (!transcript || !translated) {
    return null;
  }
  return {
    transcript,
    translated,
    model: asString(entry.model),
    detectedLanguage: asString(entry.detectedLanguage),
    targetLang: asString(entry.targetLang),
    updatedAt:
      typeof entry.updatedAt === 'number' ? entry.updatedAt : undefined,
  };
}

export function parseTranslateDelta(
  raw: unknown
): ArtistTranslateDelta | null {
  const record = asRecord(raw);
  const deltaRecord =
    record.delta && typeof record.delta === 'object'
      ? asRecord(record.delta)
      : record;
  const streamId = asString(deltaRecord.streamId);
  if (!streamId) {
    return null;
  }
  return {
    streamId,
    delta: asString(deltaRecord.delta),
    done: deltaRecord.done === true,
    error: asString(deltaRecord.error),
    ttftMs:
      typeof deltaRecord.ttftMs === 'number' ? deltaRecord.ttftMs : undefined,
    engine: asString(deltaRecord.engine),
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
    messageId?: string;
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
  // D2: fork main resolves the downloaded audio attachment by messageId
  // (DB lookup + decrypt) and forwards base64 to Artist; the renderer
  // never reads the filesystem.
  voiceTranscribeByMessage: (input: {
    conversationKey: string;
    messageId: string;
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
  voiceTranscribeByMessage: 'artist:voice-transcribe-by-message',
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
    voiceTranscribeByMessage: async (input) =>
      ipcRenderer.invoke(CHANNELS.voiceTranscribeByMessage, input) as Promise<{ result: unknown }>,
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
