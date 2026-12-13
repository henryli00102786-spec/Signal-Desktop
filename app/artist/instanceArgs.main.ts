// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Artist-managed Signal Desktop instance arguments.
// Managed mode is opt-in: Artist spawns the fork with --artist-* args.
// With no artist args, the fork keeps stock standalone behavior.

export interface ArtistInstanceArgs {
  managed: boolean;
  accountId: string;
  label: string;
  userData: string;
  pipeName: string;
  nonce: string;
}

const EMPTY: ArtistInstanceArgs = {
  managed: false,
  accountId: '',
  label: '',
  userData: '',
  pipeName: '',
  nonce: '',
};

export function parseArtistInstanceArgs(argv: ReadonlyArray<string>): ArtistInstanceArgs {
  const values = new Map<string, string>();
  for (const arg of argv) {
    const match = /^--artist-([a-z-]+)=(.*)$/.exec(arg);
    if (match) values.set(match[1], match[2]);
  }
  const accountId = values.get('account-id') ?? '';
  const userData = values.get('user-data') ?? '';
  const pipeName = values.get('pipe') ?? '';
  const nonce = values.get('nonce') ?? '';
  const managed = Boolean(accountId && userData && pipeName && nonce);
  if (!managed) return { ...EMPTY };
  return {
    managed: true,
    accountId,
    label: values.get('label') ?? accountId,
    userData,
    pipeName,
    nonce,
  };
}

export function artistWindowTitle(args: ArtistInstanceArgs, unreadSuffix = ''): string {
  if (!args.managed) return unreadSuffix ? `Signal${unreadSuffix}` : 'Signal';
  return `Artist Signal — ${args.label}${unreadSuffix}`;
}
