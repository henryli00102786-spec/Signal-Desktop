// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Artist main-process bridge for managed Signal Desktop instances.
// D1 owns lifecycle + pipe plumbing. D2 translation UI calls through the
// renderer bridge and never sends on its own.

import type { ArtistInstanceArgs } from './instanceArgs.main.ts';
import { ArtistPipeClient } from './pipeClient.main.ts';

export interface ArtistForkState {
  linked: boolean;
  number: string | null;
  aci?: string;
  forkVersion?: string;
  upstreamTag?: string;
  buildExpiration?: number;
  unread: { count: number; notifiableCount: number };
  currentConversation: {
    conversationId: string;
    conversationKey?: string;
    label?: string;
    isGroup?: boolean;
  } | null;
}

export interface ArtistMainHooks {
  focusWindow: () => void;
  hideWindow: () => void;
  showWindow: () => void;
  quit: () => void;
  setWindowTitle: (label: string) => void;
  onSettingsChanged: (params: unknown) => void;
  onDisplaySettingsChanged: (params: unknown) => void;
  onTranslateDelta: (params: unknown) => void;
  onLockState: (locked: boolean) => void;
  onCaptchaToken: (token: string) => void;
}

export class ArtistMainBridge {
  private readonly client: ArtistPipeClient;
  private locked = false;
  private wasVisibleBeforeLock = true;
  private state: ArtistForkState;

  constructor(
    private readonly args: ArtistInstanceArgs,
    private readonly hooks: ArtistMainHooks,
    initialState: Partial<ArtistForkState> = {},
  ) {
    this.state = {
      linked: false,
      number: null,
      unread: { count: 0, notifiableCount: 0 },
      currentConversation: null,
      ...initialState,
    };
    this.client = new ArtistPipeClient({
      pipeName: args.pipeName,
      nonce: args.nonce,
      accountId: args.accountId,
      forkVersion: this.state.forkVersion,
      upstreamTag: this.state.upstreamTag,
      buildExpiration: this.state.buildExpiration,
      onEvent: (method, params) => this.handleArtistEvent(method, params),
      onRequest: (method, params) => this.handleArtistRequest(method, params),
      onClose: () => {
        // Artist may restart and re-adopt this instance via
        // artist-instance.json. Keep the fork alive; Artist owns restart
        // policy.
      },
    });
  }

  start(): void {
    if (!this.args.managed) return;
    this.client.connect();
  }

  stop(): void {
    this.client.close();
  }

  reportedState(): ArtistForkState {
    return this.state;
  }

  emitReady(): void {
    this.client.emit('ready', {
      forkVersion: this.state.forkVersion,
      upstreamTag: this.state.upstreamTag,
      buildExpiration: this.state.buildExpiration,
      linked: this.state.linked,
      number: this.state.number,
      aci: this.state.aci,
      capabilities: ['conversation', 'unread', 'notification', 'translate', 'voice'],
    });
  }

  reportLinked(linked: boolean, number: string | null, aci?: string): void {
    const changed = linked !== this.state.linked || number !== this.state.number || aci !== this.state.aci;
    this.state = { ...this.state, linked, number, aci };
    if (!changed) return;
    if (linked) this.client.emit('linked', { number, aci });
    else this.client.emit('unlinked', {});
  }

  reportConversation(info: ArtistForkState['currentConversation']): void {
    this.state = { ...this.state, currentConversation: info };
    if (!info) {
      this.client.emit('conversation-cleared', {});
      return;
    }
    this.client.emit('conversation-changed', info);
  }

  reportUnread(count: number, notifiableCount: number): void {
    this.state = { ...this.state, unread: { count, notifiableCount } };
    this.client.emit('unread', { count, notifiableCount });
  }

  reportNotification(params: Record<string, unknown>): void {
    this.client.emit('notification', params);
  }

  reportWindowFocused(): void {
    this.client.emit('window', { focused: true });
  }

  emitCaptchaStarted(): void {
    this.client.emit('captcha-started', {});
  }

  emitCaptchaToken(token: string): void {
    this.client.emit('captcha-token', { token });
  }

  emitError(message: string): void {
    this.client.emit('error', { message });
  }

  async requestFromArtist(
    method: string,
    params?: unknown,
    timeoutMs?: number,
  ): Promise<unknown> {
    return this.client.request(method, params, timeoutMs);
  }

  private handleArtistEvent(method: string, params: unknown): void {
    switch (method) {
      case 'settings-changed':
        this.hooks.onSettingsChanged(params);
        return;
      case 'display-settings-changed':
        this.hooks.onDisplaySettingsChanged(params);
        return;
      case 'translate-delta':
        this.hooks.onTranslateDelta(params);
        return;
      case 'lock-state': {
        const locked = Boolean(
          (params as { locked?: unknown } | null)?.locked,
        );
        this.applyLock(locked);
        return;
      }
      case 'focus':
        if (!this.locked) this.hooks.focusWindow();
        return;
      default:
        return;
    }
  }

  private async handleArtistRequest(
    method: string,
    params: unknown,
  ): Promise<unknown> {
    const p =
      params && typeof params === 'object'
        ? (params as Record<string, unknown>)
        : {};
    switch (method) {
      case 'ping':
        return { pong: true, at: Date.now() };
      case 'get-state':
        return this.state;
      case 'focus':
        if (!this.locked) this.hooks.focusWindow();
        return { ok: true, locked: this.locked };
      case 'quit':
        // Reply first; Artist waits briefly, then force-kills stragglers.
        setTimeout(() => this.hooks.quit(), 10);
        return { ok: true };
      case 'lock':
        this.applyLock(true);
        return { ok: true, locked: true };
      case 'unlock':
        this.applyLock(false);
        return { ok: true, locked: false };
      case 'set-label': {
        const label =
          typeof p.label === 'string' ? p.label : this.args.label;
        this.hooks.setWindowTitle(label);
        return { ok: true, label };
      }
      case 'set-proxy':
        // Proxy is spawn-env based in D1; Artist restarts the instance.
        return { ok: true, restartRequired: true };
      case 'captcha-token': {
        const token = typeof p.token === 'string' ? p.token : '';
        if (token) this.hooks.onCaptchaToken(token);
        return { ok: true };
      }
      default:
        throw new Error(`unknown method: ${method}`);
    }
  }

  private applyLock(locked: boolean): void {
    if (locked === this.locked) {
      this.hooks.onLockState(locked);
      return;
    }
    this.locked = locked;
    if (locked) {
      this.wasVisibleBeforeLock = true;
      this.hooks.hideWindow();
    } else if (this.wasVisibleBeforeLock) {
      this.hooks.showWindow();
    }
    this.hooks.onLockState(locked);
  }
}
