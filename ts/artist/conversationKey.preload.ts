// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Resolves the Artist-canonical conversationKey for a Desktop
// conversationId (design §5.2): direct = ACI lowercase, group =
// canonical base64 groupId, note-to-self = own ACI. Shared by the
// composer preview/guard and the message translation blocks; the
// reporter in artistIntegration.preload.ts uses the same mapping.

import { itemStorage } from '../textsecure/Storage.dom.ts';
import { conversationKeyForReport } from './artistReporter.preload.ts';

export type ArtistConversationRef = {
  conversationKey: string;
  isGroup: boolean;
  label: string;
};

export function resolveArtistConversation(
  conversationId: string
): ArtistConversationRef {
  try {
    const conversation = window.ConversationController.get(conversationId);
    const isGroup = conversation?.get('type') === 'group';
    const ownAci = itemStorage.user.getAci();
    const serviceId = conversation?.getServiceId() ?? null;
    const conversationKey = conversationKeyForReport({
      conversationId,
      serviceId,
      groupId: conversation?.get('groupId') ?? null,
      isGroup,
      isMe: Boolean(ownAci && serviceId === ownAci),
      ownAci,
    });
    return {
      conversationKey,
      isGroup,
      label: conversation?.getTitle() ?? conversationId,
    };
  } catch {
    // ConversationController.get throws before initial fetch completes;
    // fall back to the Desktop id so callers can retry on next render.
    return { conversationKey: conversationId, isGroup: false, label: conversationId };
  }
}
