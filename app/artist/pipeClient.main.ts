// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Artist pipe client for the Signal Desktop fork main process.
// Protocol: artist-signal-ipc/1, NDJSON over a per-instance local pipe/socket.
// Local-only by construction: Artist creates the pipe; the fork only connects
// to the exact pipe name passed in --artist-pipe and proves the nonce in hello.

import * as net from 'node:net';
import { randomUUID } from 'node:crypto';

export const ARTIST_SIGNAL_IPC_PROTOCOL = 'artist-signal-ipc/1';
export const ARTIST_SIGNAL_MAX_LINE_BYTES = 20 * 1024 * 1024;

export type PipeKind = 'req' | 'res' | 'evt';

export interface PipeMessage {
  v: 1;
  kind: PipeKind;
  id?: string;
  method: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: string; message: string };
}

export interface ArtistPipeClientOptions {
  pipeName: string;
  nonce: string;
  accountId: string;
  forkVersion?: string;
  upstreamTag?: string;
  buildExpiration?: number;
  onEvent: (method: string, params: unknown) => void;
  onRequest: (method: string, params: unknown) => Promise<unknown>;
  onClose?: (reason: string) => void;
}

export class ArtistPipeClient {
  private socket: net.Socket | null = null;
  private buffer = '';
  private authenticated = false;
  private closed = false;
  private readonly pending = new Map<string, {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();

  constructor(private readonly opts: ArtistPipeClientOptions) {}

  get connected(): boolean {
    return Boolean(this.socket && this.authenticated && !this.socket.destroyed);
  }

  connect(): void {
    if (this.socket) return;
    this.closed = false;
    const socket = net.connect(this.opts.pipeName);
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('connect', () => {
      this.send({
        v: 1,
        kind: 'req',
        id: 'hello-1',
        method: 'hello',
        params: {
          protocol: ARTIST_SIGNAL_IPC_PROTOCOL,
          nonce: this.opts.nonce,
          forkVersion: this.opts.forkVersion,
          upstreamTag: this.opts.upstreamTag,
          buildExpiration: this.opts.buildExpiration,
          capabilities: ['conversation', 'unread', 'notification', 'translate', 'voice'],
        },
      });
    });
    socket.on('data', (chunk: string) => this.onData(chunk));
    socket.on('error', () => this.onSocketClose('socket_error'));
    socket.on('close', () => this.onSocketClose('socket_closed'));
  }

  close(): void {
    this.closed = true;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('pipe_closed'));
    }
    this.pending.clear();
    try { this.socket?.destroy(); } catch { /* ignore */ }
    this.socket = null;
    this.authenticated = false;
  }

  emit(method: string, params?: unknown): boolean {
    return this.send({ v: 1, kind: 'evt', method, params });
  }

  async request(method: string, params?: unknown, timeoutMs = 10000): Promise<unknown> {
    if (!this.connected) throw new Error('pipe_not_connected');
    const id = randomUUID();
    const promise = new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`pipe_timeout:${method}`));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
    });
    if (!this.send({ v: 1, kind: 'req', id, method, params })) {
      const pending = this.pending.get(id);
      if (pending) {
        clearTimeout(pending.timer);
        this.pending.delete(id);
      }
      throw new Error('pipe_send_failed');
    }
    return promise;
  }

  private onSocketClose(reason: string): void {
    const wasAuthenticated = this.authenticated;
    this.socket = null;
    this.authenticated = false;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('pipe_closed'));
    }
    this.pending.clear();
    if (!this.closed && wasAuthenticated) this.opts.onClose?.(reason);
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    if (Buffer.byteLength(this.buffer, 'utf8') > ARTIST_SIGNAL_MAX_LINE_BYTES) {
      this.socket?.destroy();
      return;
    }
    for (;;) {
      const idx = this.buffer.indexOf('\n');
      if (idx < 0) return;
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      let msg: PipeMessage;
      try {
        msg = JSON.parse(line) as PipeMessage;
      } catch {
        continue;
      }
      void this.handleMessage(msg);
    }
  }

  private async handleMessage(msg: PipeMessage): Promise<void> {
    if (!msg || msg.v !== 1 || typeof msg.method !== 'string') return;
    if (!this.authenticated) {
      if (msg.kind === 'res' && msg.method === 'hello' && !msg.error) {
        this.authenticated = true;
        return;
      }
      this.socket?.destroy();
      return;
    }
    if (msg.kind === 'res') {
      const id = typeof msg.id === 'string' ? msg.id : '';
      const pending = this.pending.get(id);
      if (!pending) return;
      this.pending.delete(id);
      clearTimeout(pending.timer);
      if (msg.error) pending.reject(new Error(msg.error.message || 'pipe_error'));
      else pending.resolve(msg.result);
      return;
    }
    if (msg.kind === 'evt') {
      this.opts.onEvent(msg.method, msg.params);
      return;
    }
    if (msg.kind === 'req') {
      try {
        const result = await this.opts.onRequest(msg.method, msg.params);
        this.send({ v: 1, kind: 'res', id: msg.id, method: msg.method, result });
      } catch (error) {
        this.send({
          v: 1,
          kind: 'res',
          id: msg.id,
          method: msg.method,
          error: { code: 'request_failed', message: error instanceof Error ? error.message : String(error) },
        });
      }
    }
  }

  private send(msg: PipeMessage): boolean {
    if (!this.socket || this.socket.destroyed) return false;
    const line = `${JSON.stringify(msg)}\n`;
    if (Buffer.byteLength(line, 'utf8') > ARTIST_SIGNAL_MAX_LINE_BYTES) return false;
    try {
      this.socket.write(line);
      return true;
    } catch {
      return false;
    }
  }
}
