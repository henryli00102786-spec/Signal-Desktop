// D1 fork-side test sketch. Port to Signal Desktop's test harness during
// fork integration; assertions mirror the Artist-side D1 fixtures.

import { parseArtistInstanceArgs } from '../../../app/artist/instanceArgs.main';
import { ArtistReporter, conversationKeyForReport } from '../../artist/artistReporter.preload';

export function runArtistD1Assertions(assert: (cond: boolean, message: string) => void): void {
  const unmanaged = parseArtistInstanceArgs([]);
  assert(unmanaged.managed === false, 'no artist args means unmanaged');

  const managed = parseArtistInstanceArgs([
    '--artist-account-id=acct-1',
    '--artist-label=Signal A',
    '--artist-user-data=/tmp/artist-signal/acct-1',
    '--artist-pipe=\\\\.\\pipe\\artist-signal-acct-1',
    '--artist-nonce=nonce',
  ]);
  assert(managed.managed === true && managed.accountId === 'acct-1', 'artist args enable managed mode');

  assert(conversationKeyForReport({ conversationId: 'ABC', serviceId: 'ABC' }) === 'abc', 'direct key lowercases');
  assert(conversationKeyForReport({ conversationId: 'g', groupId: 'AAEC', isGroup: true }) === 'AAEC', 'group key preserved');
  assert(conversationKeyForReport({ conversationId: 'me', isMe: true, ownAci: 'SELF' }) === 'self', 'note-to-self uses own ACI');

  const seen: string[] = [];
  const reporter = new ArtistReporter({
    conversationChanged: (info) => seen.push(info ? info.conversationId : 'cleared'),
    unread: (count, notifiable) => seen.push(`${count}/${notifiable}`),
    notification: () => seen.push('notification'),
    windowFocused: () => seen.push('focus'),
  });
  reporter.reportConversation({ conversationId: 'a' });
  reporter.reportConversation({ conversationId: 'a' });
  reporter.reportUnread(2, 1);
  reporter.reportUnread(2, 1);
  assert(seen.join(',') === 'a,2/1', 'reporter dedupes conversation and unread');
}
