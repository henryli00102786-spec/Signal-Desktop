// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Punctuation stripping for displayed/filled translations. Mirrors the
// Artist-side semantics (src/main/punctuation.ts): remove every char in
// the configured list, collapse runs of spaces/tabs, trim. The fork
// applies it to preview-filled text and to displayed incoming/voice
// translations when the effective setting carries punctuation.strip.

import { MENTION_TOKEN_PATTERN } from './mentionFill.std.ts';

export type PunctuationSetting = {
  strip: boolean;
  list: string | ReadonlyArray<string>;
};

export function punctuationCharSet(
  punctuation: PunctuationSetting | null | undefined
): Set<string> | null {
  if (!punctuation?.strip) {
    return null;
  }
  const raw = Array.isArray(punctuation.list)
    ? punctuation.list.join('')
    : punctuation.list;
  if (!raw) {
    return null;
  }
  return new Set([...raw]);
}

function stripWithSet(text: string, set: Set<string>): string {
  let out = '';
  for (const ch of text) {
    if (!set.has(ch)) {
      out += ch;
    }
  }
  return out;
}

export function stripPunctuation(
  text: string,
  punctuation: PunctuationSetting | null | undefined
): string {
  const set = punctuationCharSet(punctuation);
  if (!set) {
    return text;
  }
  return stripWithSet(text, set).replace(/[ \t]{2,}/g, ' ').trim();
}

// Strip punctuation from a tokenized translation without touching the
// mention tokens themselves, so token verification and range
// reassembly stay exact. Whitespace is collapsed per segment (never
// trimmed mid-text, which would eat spaces around mentions); the
// tokenized result is trimmed at the edges only.
export function stripPunctuationPreservingTokens(
  tokenized: string,
  punctuation: PunctuationSetting | null | undefined
): string {
  const set = punctuationCharSet(punctuation);
  if (!set) {
    return tokenized;
  }
  // Walk token matches so tokens survive verbatim.
  let out = '';
  let lastIndex = 0;
  for (const match of tokenized.matchAll(MENTION_TOKEN_PATTERN)) {
    const matchIndex = match.index ?? 0;
    out += stripWithSet(tokenized.slice(lastIndex, matchIndex), set).replace(
      /[ \t]{2,}/g,
      ' '
    );
    out += match[0];
    lastIndex = matchIndex + match[0].length;
  }
  out += stripWithSet(tokenized.slice(lastIndex), set).replace(
    /[ \t]{2,}/g,
    ' '
  );
  return out.trim();
}
