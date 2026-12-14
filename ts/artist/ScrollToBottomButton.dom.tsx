// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// WhatsApp-style scroll-to-bottom button: circular light surface,
// centered down-chevron, subtle shadow, new-message count pill on
// the top edge. Presentation only — Timeline owns scroll position,
// badge counting, and the click behavior (scroll to latest message).
// Inline styles with light-dark() keep it theme-safe without adding
// an Artist stylesheet to the upstream manifest.

import type { CSSProperties, JSX } from 'react';

import { ArtistStrings } from './artistStrings.std.ts';
import { scrollBadgeText } from './scrollToBottomLogic.std.ts';

export type ArtistScrollToBottomButtonProps = {
  count: number;
  onClick: () => void;
};

const buttonStyle: CSSProperties = {
  position: 'relative',
  height: 44,
  width: 44,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: '50%',
  border: 'none',
  cursor: 'pointer',
  backgroundColor: 'light-dark(#ffffff, #3b3b3b)',
  color: 'light-dark(#5e5e5e, #dedede)',
  boxShadow:
    '0 1px 3px rgba(0, 0, 0, 0.2), 0 4px 12px rgba(0, 0, 0, 0.16)',
};

const badgeStyle: CSSProperties = {
  position: 'absolute',
  top: -8,
  left: '50%',
  transform: 'translateX(-50%)',
  height: 18,
  minWidth: 18,
  borderRadius: 9,
  padding: '1px 5px',
  backgroundColor: '#2c6bed',
  color: '#ffffff',
  fontSize: 11,
  lineHeight: '16px',
  textAlign: 'center',
  boxShadow: '0 1px 4px rgba(0, 0, 0, 0.24)',
  pointerEvents: 'none',
};

export function ArtistScrollToBottomButton({
  count,
  onClick,
}: ArtistScrollToBottomButtonProps): JSX.Element {
  const badgeText = scrollBadgeText(count);
  return (
    <button
      type="button"
      style={buttonStyle}
      onClick={onClick}
      title={ArtistStrings.scrollToBottom}
      aria-label={ArtistStrings.scrollToBottom}
    >
      {badgeText ? <span style={badgeStyle}>{badgeText}</span> : null}
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d="M5.5 9.5 12 16l6.5-6.5"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
