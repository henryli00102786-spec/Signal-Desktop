// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Renderer IPC for Artist bridge calls. The renderer never talks to the
// Artist pipe directly; fork main owns the pipe and forwards requests.
// D2: voice transcription resolves attachment bytes here in main (DB
// lookup + decrypt) so the renderer never reads the filesystem.

import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import {
  getAttachmentsPath,
  readAndDecryptDataFromDisk,
} from '../attachments.node.ts';
import { isPathInside } from '../../ts/util/isPathInside.node.ts';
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
  voiceTranscribeByMessage: 'artist:voice-transcribe-by-message',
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

// Main-process dependencies for voice-by-message resolution, wired in
// app/main.main.ts (MainSQL + userData path). Optional so unit tests
// and early startup can register IPC without them; the voice handler
// then returns a visible voice_unavailable result.
export interface ArtistVoiceDeps {
  sqlRead: (method: 'getMessageById', id: string) => Promise<unknown>;
  userDataPath: string;
}

const MAX_VOICE_AUDIO_BYTES = 12 * 1024 * 1024;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

type VoiceAttachmentLike = {
  contentType?: unknown;
  path?: unknown;
  localKey?: unknown;
  size?: unknown;
};

async function transcribeVoiceByMessage(
  bridge: ArtistMainBridge,
  deps: ArtistVoiceDeps | undefined,
  params: unknown,
): Promise<unknown> {
  const p = asRecord(params);
  const messageId = asString(p.messageId);
  const fail = (error: string, detail: string) => ({
    result: { ok: false, error, detail },
  });
  if (!messageId) {
    return fail('message_missing', 'messageId is required');
  }
  if (!deps) {
    return fail('voice_unavailable', 'fork main voice deps not wired');
  }
  try {
    const message = asRecord(
      await deps.sqlRead('getMessageById', messageId),
    );
    const attachments = Array.isArray(message.attachments)
      ? (message.attachments as Array<VoiceAttachmentLike>)
      : [];
    const attachment = attachments.find(
      candidate =>
        typeof candidate.contentType === 'string' &&
        candidate.contentType.startsWith('audio/') &&
        typeof candidate.path === 'string' &&
        candidate.path.length > 0,
    );
    if (!attachment || typeof attachment.path !== 'string') {
      return fail('audio_not_downloaded', '语音附件尚未下载');
    }
    const declaredSize =
      typeof attachment.size === 'number' ? attachment.size : 0;
    if (declaredSize > MAX_VOICE_AUDIO_BYTES) {
      return fail('audio_too_large', '语音附件超过 12MB 上限');
    }
    const attachmentsRoot = getAttachmentsPath(deps.userDataPath);
    const absolutePath = join(attachmentsRoot, attachment.path);
    if (!isPathInside(absolutePath, attachmentsRoot)) {
      return fail('audio_path_invalid', '语音附件路径无效');
    }

    let bytes: Uint8Array;
    if (typeof attachment.localKey === 'string' && attachment.localKey) {
      bytes = await readAndDecryptDataFromDisk({
        absolutePath,
        keysBase64: attachment.localKey,
        size: declaredSize,
      });
    } else {
      // Legacy v1 attachments are stored as plaintext files.
      const info = await stat(absolutePath);
      if (info.size > MAX_VOICE_AUDIO_BYTES) {
        return fail('audio_too_large', '语音附件超过 12MB 上限');
      }
      bytes = await readFile(absolutePath);
    }
    if (bytes.byteLength === 0) {
      return fail('audio_empty', '语音附件为空');
    }
    if (bytes.byteLength > MAX_VOICE_AUDIO_BYTES) {
      return fail('audio_too_large', '语音附件超过 12MB 上限');
    }

    return bridge.requestFromArtist(
      'voice-transcribe',
      {
        conversationKey: asString(p.conversationKey),
        messageId,
        audioBase64: Buffer.from(bytes).toString('base64'),
        sourceLang: asString(p.sourceLang) || 'auto',
        targetLang: asString(p.targetLang) || 'zh-Hans',
        isGroup: p.isGroup === true,
      },
      120000,
    );
  } catch (error) {
    return fail(
      'transcribe_failed',
      error instanceof Error ? error.message : 'voice resolution failed',
    );
  }
}

export function registerArtistIpc(
  ipcMain: ArtistIpcMainLike,
  bridge: ArtistMainBridge,
  args: ArtistInstanceArgs,
  voiceDeps?: ArtistVoiceDeps,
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
    ARTIST_IPC_CHANNELS.voiceTranscribeByMessage,
    async (_event, params) =>
      transcribeVoiceByMessage(bridge, voiceDeps, params),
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
