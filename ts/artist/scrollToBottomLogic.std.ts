// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Pure logic for the Artist scroll-to-bottom ("回到底部") button.
// Visibility derives from scroll position only (distance from the
// bottom of the scroll container); the badge counts messages appended
// while the user is scrolled away and resets at the bottom. Keeping
// this DOM-free lets the fork test suite cover it without Electron.

export const SCROLL_TO_BOTTOM_MIN_DISTANCE_PX = 400;
export const SCROLL_TO_BOTTOM_VIEWPORT_FACTOR = 1.5;

// Distance (px) the user must be from the bottom before the button
// appears: 400px, or 1.5 viewport heights on very short viewports,
// whichever is reached first.
export function scrollAwayThresholdPx(viewportHeight: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return SCROLL_TO_BOTTOM_MIN_DISTANCE_PX;
  }
  return Math.min(
    SCROLL_TO_BOTTOM_MIN_DISTANCE_PX,
    viewportHeight * SCROLL_TO_BOTTOM_VIEWPORT_FACTOR
  );
}

export function isScrollToBottomVisible(
  distanceFromBottom: number,
  viewportHeight: number
): boolean {
  if (!Number.isFinite(distanceFromBottom)) {
    return false;
  }
  return distanceFromBottom > scrollAwayThresholdPx(viewportHeight);
}

export type ScrollBadgeItemLike = {
  id: string;
  type: string;
  messages?: ReadonlyArray<unknown> | undefined;
};

// Count messages appended after the previous newest item. Returns 0
// when the previous newest item is no longer present (list replaced,
// e.g. conversation switch or jump), so the badge never inherits a
// stale count across lists.
export function countAppendedMessages(
  previousItems: ReadonlyArray<ScrollBadgeItemLike>,
  nextItems: ReadonlyArray<ScrollBadgeItemLike>
): number {
  const previousLast = previousItems[previousItems.length - 1];
  const nextLast = nextItems[nextItems.length - 1];
  if (!previousLast || !nextLast || previousLast.id === nextLast.id) {
    return 0;
  }
  const previousLastIndex = nextItems.findIndex(
    item => item.id === previousLast.id
  );
  if (previousLastIndex < 0) {
    return 0;
  }
  let count = 0;
  for (let i = previousLastIndex + 1; i < nextItems.length; i += 1) {
    const item = nextItems[i];
    if (!item) {
      continue;
    }
    count += item.type === 'none' ? 1 : (item.messages?.length ?? 0);
  }
  return count;
}

// Badge state transition: arrivals accumulate only while the button
// is visible (user scrolled away); reaching the bottom resets to 0.
export function nextScrollBadgeCount(
  currentCount: number,
  appendedCount: number,
  buttonVisible: boolean
): number {
  if (!buttonVisible) {
    return 0;
  }
  return Math.max(0, currentCount) + Math.max(0, appendedCount);
}

export function scrollBadgeText(count: number): string | undefined {
  if (count <= 0) {
    return undefined;
  }
  return count < 100 ? count.toString() : '99+';
}
