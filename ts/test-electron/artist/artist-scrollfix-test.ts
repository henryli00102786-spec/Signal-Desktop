// Scrollfix fork-side tests: scroll-to-bottom visibility threshold,
// appended-message counting, badge transitions, badge text, and the
// preview label string. Pure modules only, same assertion style as
// the D1/D2 suites (runs under test-electron and plain Node
// type-stripping).

import { ArtistStrings } from '../../artist/artistStrings.std';
import {
  countAppendedMessages,
  isScrollToBottomVisible,
  nextScrollBadgeCount,
  scrollAwayThresholdPx,
  scrollBadgeText,
  SCROLL_TO_BOTTOM_MIN_DISTANCE_PX,
  type ScrollBadgeItemLike,
} from '../../artist/scrollToBottomLogic.std';

function item(
  id: string,
  type = 'none',
  messageCount?: number
): ScrollBadgeItemLike {
  return {
    id,
    type,
    messages:
      messageCount == null
        ? undefined
        : Array.from({ length: messageCount }, () => ({})),
  };
}

export function runArtistScrollfixAssertions(
  assert: (cond: boolean, message: string) => void
): void {
  // ---- visibility threshold ----
  assert(
    scrollAwayThresholdPx(800) === SCROLL_TO_BOTTOM_MIN_DISTANCE_PX,
    'tall viewport threshold is the 400px floor'
  );
  assert(
    scrollAwayThresholdPx(200) === 300,
    'short viewport threshold is 1.5 viewport heights'
  );
  assert(
    scrollAwayThresholdPx(0) === SCROLL_TO_BOTTOM_MIN_DISTANCE_PX,
    'zero viewport falls back to the 400px floor'
  );
  assert(
    scrollAwayThresholdPx(Number.NaN) === SCROLL_TO_BOTTOM_MIN_DISTANCE_PX,
    'NaN viewport falls back to the 400px floor'
  );
  assert(
    isScrollToBottomVisible(0, 800) === false,
    'at bottom hides the button'
  );
  assert(
    isScrollToBottomVisible(400, 800) === false,
    'exactly at threshold hides the button'
  );
  assert(
    isScrollToBottomVisible(401, 800) === true,
    'beyond threshold shows the button'
  );
  assert(
    isScrollToBottomVisible(350, 200) === true,
    'short viewport shows the button beyond 1.5 viewports'
  );
  assert(
    isScrollToBottomVisible(Number.NaN, 800) === false,
    'NaN distance hides the button'
  );

  // ---- appended-message counting ----
  const base = [item('a'), item('b'), item('c')];
  assert(
    countAppendedMessages(base, base) === 0,
    'identical lists append nothing'
  );
  assert(
    countAppendedMessages(base, [...base, item('d')]) === 1,
    'one appended message counts 1'
  );
  assert(
    countAppendedMessages(base, [...base, item('d'), item('e')]) === 2,
    'two appended messages count 2'
  );
  assert(
    countAppendedMessages(
      base,
      [...base, item('g', 'group-updates', 3), item('d')]
    ) === 4,
    'collapsed sets count their messages'
  );
  assert(
    countAppendedMessages(base, [item('x'), ...base, item('d')]) === 1,
    'prepended history does not inflate the count'
  );
  assert(
    countAppendedMessages(base, [item('x'), item('y')]) === 0,
    'replaced list counts nothing (no stale badge)'
  );
  assert(
    countAppendedMessages([], [item('a')]) === 0,
    'empty previous list counts nothing'
  );
  assert(
    countAppendedMessages(base, []) === 0,
    'empty next list counts nothing'
  );

  // ---- badge transitions ----
  assert(
    nextScrollBadgeCount(0, 1, true) === 1,
    'arrival while scrolled away increments'
  );
  assert(
    nextScrollBadgeCount(2, 3, true) === 5,
    'arrivals accumulate while scrolled away'
  );
  assert(
    nextScrollBadgeCount(5, 1, false) === 0,
    'reaching the bottom resets the badge'
  );
  assert(
    nextScrollBadgeCount(5, 0, true) === 5,
    'no arrival keeps the badge while scrolled away'
  );
  assert(
    nextScrollBadgeCount(-2, -1, true) === 0,
    'negative inputs clamp to zero'
  );

  // ---- badge text ----
  assert(scrollBadgeText(0) === undefined, 'zero count hides badge text');
  assert(scrollBadgeText(1) === '1', 'badge text renders small counts');
  assert(scrollBadgeText(99) === '99', 'badge text renders 99');
  assert(scrollBadgeText(100) === '99+', 'badge text caps at 99+');

  // ---- preview label (engine prefix dropped per user E2E) ----
  assert(
    ArtistStrings.previewLabel === '译文预览：',
    'preview label is plain 译文预览：'
  );
  assert(
    ArtistStrings.scrollToBottom === '回到底部',
    'scroll-to-bottom label present'
  );
}
