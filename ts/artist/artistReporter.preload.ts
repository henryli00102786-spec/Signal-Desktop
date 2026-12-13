// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Conversation/unread/notification reporters for the Artist fork.
// Reporters observe upstream state; they do not mutate Signal data.

export interface ArtistConversationReport {
  conversationId: string;
  conversationKey?: string;
  label?: string;
  isGroup?: boolean;
}

export interface ArtistReporterSink {
  conversationChanged: (info: ArtistConversationReport | null) => void;
  unread: (count: number, notifiableCount: number) => void;
  notification: (params: Record<string, unknown>) => void;
  windowFocused: () => void;
}

export class ArtistReporter {
  private lastConversationKey = '';
  private lastUnread = '';

  constructor(private readonly sink: ArtistReporterSink) {}

  reportConversation(info: ArtistConversationReport | null): void {
    const key = info ? `${info.conversationId}|${info.conversationKey ?? ''}|${info.isGroup ? 'g' : 'd'}` : '';
    if (key === this.lastConversationKey) return;
    this.lastConversationKey = key;
    this.sink.conversationChanged(info);
  }

  reportUnread(count: number, notifiableCount: number): void {
    const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    const safeNotifiable = Number.isFinite(notifiableCount) ? Math.max(0, Math.floor(notifiableCount)) : 0;
    const key = `${safeCount}/${safeNotifiable}`;
    if (key === this.lastUnread) return;
    this.lastUnread = key;
    this.sink.unread(safeCount, safeNotifiable);
  }

  reportNotification(params: Record<string, unknown>): void {
    this.sink.notification(params);
  }

  reportWindowFocused(): void {
    this.sink.windowFocused();
  }
}

export function conversationKeyForReport(input: {
  conversationId: string;
  serviceId?: string | null;
  groupId?: string | null;
  isGroup?: boolean;
  isMe?: boolean;
  ownAci?: string | null;
}): string {
  if (input.isGroup) return input.groupId ?? input.conversationId;
  if (input.isMe && input.ownAci) return input.ownAci.toLowerCase();
  return (input.serviceId ?? input.conversationId).toLowerCase();
}
