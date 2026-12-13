// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Renderer-side Artist integration for managed Signal Desktop instances.
// Managed mode is detected from RendererConfig.argv (main passes the full
// process argv), so hooks can check synchronously after init.

import { ipcRenderer } from 'electron';

import { getSelectedConversationId } from '../state/selectors/nav.std.ts';
import { itemStorage } from '../textsecure/Storage.dom.ts';
import {
  createArtistBridge,
  type ArtistBridge,
  type EffectiveSignalSetting,
} from './artistBridge.preload.ts';
import {
  ArtistReporter,
  conversationKeyForReport,
} from './artistReporter.preload.ts';
import { ArtistSettingsCache } from './artistSettings.preload.ts';

export interface ArtistSignalWindowApi {
  isManaged: () => boolean;
  bridge: ArtistBridge;
  settings: ArtistSettingsCache;
  reportUnread: (count: number, notifiableCount: number) => void;
  reportNotification: (params: Record<string, unknown>) => void;
}

function parseArtistLabelFromArgv(): string | null {
  try {
    const argv = JSON.parse(window.SignalContext.config.argv ?? '[]') as Array<string>;
    let managed = false;
    let label: string | null = null;
    for (const arg of argv) {
      if (arg.startsWith('--artist-account-id=')) managed = true;
      if (arg.startsWith('--artist-label=')) {
        label = arg.slice('--artist-label='.length);
      }
    }
    return managed ? (label ?? '') : null;
  } catch {
    return null;
  }
}

let initialized = false;

export function initArtistIntegration(): void {
  if (initialized) return;
  initialized = true;
  const label = parseArtistLabelFromArgv();
  if (label === null) return;

  const bridge = createArtistBridge(ipcRenderer);
  const settings = new ArtistSettingsCache(bridge);
  const reporter = new ArtistReporter({
    conversationChanged: info => {
      ipcRenderer.send('artist:report-conversation', info);
      if (info) {
        void settings
          .get({
            conversationId: info.conversationId,
            conversationKey: info.conversationKey,
            label: info.label,
            isGroup: info.isGroup,
          })
          .catch(() => undefined);
      }
    },
    unread: (count, notifiableCount) => {
      ipcRenderer.send('artist:report-unread', { count, notifiableCount });
    },
    notification: params => {
      ipcRenderer.send('artist:report-notification', params);
    },
    windowFocused: () => {
      ipcRenderer.send('artist:report-window-focused', {});
    },
  });

  window.ArtistSignal = {
    isManaged: () => true,
    bridge,
    settings,
    reportUnread: (count, notifiableCount) =>
      reporter.reportUnread(count, notifiableCount),
    reportNotification: params => reporter.reportNotification(params),
  };

  ipcRenderer.on('artist:title', (_event, nextLabel: unknown) => {
    if (typeof nextLabel !== 'string') return;
    const title = `Artist Signal — ${nextLabel}`;
    window.getTitle = () => title;
    window.document.title = title;
  });
  ipcRenderer.on('artist:lock-state', (_event, params: unknown) => {
    const locked = Boolean(
      (params as { locked?: unknown } | null)?.locked,
    );
    window.document.documentElement.dataset.artistLocked = locked
      ? 'true'
      : 'false';
  });

  const reportConversation = (): void => {
    try {
      const state = window.reduxStore?.getState();
      if (!state) return;
      const conversationId = getSelectedConversationId(state);
      if (!conversationId) {
        reporter.reportConversation(null);
        return;
      }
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
      reporter.reportConversation({
        conversationId,
        conversationKey,
        label: conversation?.getTitle() ?? conversationId,
        isGroup,
      });
    } catch {
      // ConversationController.get throws before initial fetch completes.
    }
  };

  const reportLinked = (): void => {
    try {
      const aci = itemStorage.user.getAci();
      const number = itemStorage.user.getOptionalNumber() ?? null;
      ipcRenderer.send('artist:report-linked', {
        linked: Boolean(aci),
        number,
        aci: aci ?? undefined,
      });
    } catch {
      // Storage not ready yet; the interval below retries.
    }
  };

  const subscribe = (): boolean => {
    const store = window.reduxStore;
    if (!store?.subscribe) return false;
    store.subscribe(() => {
      reportConversation();
      reportLinked();
    });
    reportConversation();
    reportLinked();
    return true;
  };

  if (!subscribe()) {
    const timer = window.setInterval(() => {
      if (subscribe()) window.clearInterval(timer);
    }, 500);
  }
  window.setInterval(reportLinked, 5000);
  window.addEventListener('focus', () => reporter.reportWindowFocused());

  void ipcRenderer
    .invoke('artist:is-managed')
    .then(() => undefined)
    .catch(() => undefined);
}

export type { EffectiveSignalSetting };
