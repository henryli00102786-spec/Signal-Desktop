// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Renderer IPC for Artist bridge calls. The renderer never talks to the
// Artist pipe directly; fork main owns the pipe and forwards requests.

import type { ArtistInstanceArgs } from './instanceArgs.main.ts';
import type { ArtistForkState, ArtistMainBridge } from './artistMain.main.ts';

export const ARTIST_IPC_CHANNELS = {
  isManaged: 'artist:is-managed',
  getConversationSetting: 'artist:get-conversation-setting',
  translate: 'artist:translate',
  translateCacheLookup: 'artist:translate-cache-lookup',
  translateStreamStart: 'artist:translate-stream-start',
  translateStreamAbort: 'artist:translate-stream-abort',
  voiceTranscribe: 'artist:voice-transcribe',
  voiceTranscriptGet: 'artist:voice-transcript-get',
  reportError: 'artist:report-error',
  reportConversation: 'artist:report-conversation',
  reportUnread: 'artist:report-unread',
  reportNotification: 'artist:report-notification',
  reportLinked: 'artist:report-linked',
  reportWindowFocused: 'artist:report-window-focused',
  settingsChanged: 'artist:settings-changed',
  displaySettingsChanged: 'artist:display-settings-changed',
  translateDelta: 'artist:translate-delta',
  lockState: 'artist:lock-state',
  title: 'artist:title',
} as const;

export interface ArtistIpcMainLike {
  handle: (
    channel: string,
    listener: (event: unknown, params: unknown) => Promise<unknown> | unknown,
  ) => void;
  on: (
    channel: string,
    listener: (event: unknown, params: unknown) => void,
  ) => void;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

export function registerArtistIpc(
  ipcMain: ArtistIpcMainLike,
  bridge: ArtistMainBridge,
  args: ArtistInstanceArgs,
): void {
  ipcMain.handle(ARTIST_IPC_CHANNELS.isManaged, async () => ({
    managed: args.managed,
    accountId: args.accountId,
    label: args.label,
  }));
  ipcMain.handle(
    ARTIST_IPC_CHANNELS.getConversationSetting,
    async (_event, params) =>
      bridge.requestFromArtist('get-conversation-setting', params, 5000),
  );
  ipcMain.handle(ARTIST_IPC_CHANNELS.translate, async (_event, params) =>
    bridge.requestFromArtist('translate', params, 30000),
  );
  ipcMain.handle(
    ARTIST_IPC_CHANNELS.translateCacheLookup,
    async (_event, params) =>
      bridge.requestFromArtist('translate-cache-lookup', params, 5000),
  );
  ipcMain.handle(
    ARTIST_IPC_CHANNELS.translateStreamStart,
    async (_event, params) =>
      bridge.requestFromArtist('translate-stream-start', params, 5000),
  );
  ipcMain.handle(
    ARTIST_IPC_CHANNELS.translateStreamAbort,
    async (_event, params) =>
      bridge.requestFromArtist('translate-stream-abort', params, 5000),
  );
  ipcMain.handle(ARTIST_IPC_CHANNELS.voiceTranscribe, async (_event, params) =>
    bridge.requestFromArtist('voice-transcribe', params, 120000),
  );
  ipcMain.handle(
    ARTIST_IPC_CHANNELS.voiceTranscriptGet,
    async (_event, params) =>
      bridge.requestFromArtist('voice-transcript-get', params, 5000),
  );
  ipcMain.handle(ARTIST_IPC_CHANNELS.reportError, async (_event, params) => {
    const message =
      typeof asRecord(params).message === 'string'
        ? (asRecord(params).message as string)
        : 'Artist fork error';
    bridge.emitError(message);
    return { ok: true };
  });

  ipcMain.on(ARTIST_IPC_CHANNELS.reportConversation, (_event, params) => {
    bridge.reportConversation(
      params as ArtistForkState['currentConversation'],
    );
  });
  ipcMain.on(ARTIST_IPC_CHANNELS.reportUnread, (_event, params) => {
    const p = asRecord(params);
    bridge.reportUnread(
      typeof p.count === 'number' ? p.count : 0,
      typeof p.notifiableCount === 'number' ? p.notifiableCount : 0,
    );
  });
  ipcMain.on(ARTIST_IPC_CHANNELS.reportNotification, (_event, params) => {
    bridge.reportNotification(asRecord(params));
  });
  ipcMain.on(ARTIST_IPC_CHANNELS.reportLinked, (_event, params) => {
    const p = asRecord(params);
    bridge.reportLinked(
      p.linked === true,
      typeof p.number === 'string' ? p.number : null,
      typeof p.aci === 'string' ? p.aci : undefined,
    );
  });
  ipcMain.on(ARTIST_IPC_CHANNELS.reportWindowFocused, () => {
    bridge.reportWindowFocused();
  });
}
