// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Mention-safe translation fill (design §4.2.1).
//
// Draft text carries one U+FFFC per mention. Before translation each
// U+FFFC is replaced with a private-use token \uE000<i>\uE001 (digits
// survive translation engines; the delimiters are not letters or
// punctuation engines rewrite). On completion every token must appear
// exactly once, in ascending order; any deviation refuses the fill so a
// mention is never silently dropped, duplicated, or reordered.
// Formatting ranges have no well-defined mapping across translation and
// are dropped on fill (the preview bar surfaces that hint).

import type { DraftBodyRangeMention } from '../types/BodyRange.std.ts';

export const MENTION_PLACEHOLDER = '\uFFFC';

export type MentionInfo = {
  mentionAci: string;
  replacementText: string;
};

// Structural view of a draft/hydrated body range. Hydrated mentions carry
// an extra conversationID field, which this module ignores.
export type MentionRangeLike = {
  start: number;
  length: number;
  mentionAci?: string;
  replacementText?: string;
  style?: unknown;
};

export type TokenizeResult = {
  ok: boolean;
  tokenized: string;
  mentions: Array<MentionInfo>;
  hasFormatting: boolean;
};

export type ReassembleResult =
  | {
      ok: true;
      text: string;
      ranges: Array<DraftBodyRangeMention>;
    }
  | { ok: false };

export const MENTION_TOKEN_PATTERN = /\uE000(\d+)\uE001/g;

export function mentionToken(index: number): string {
  return `\uE000${index}\uE001`;
}

function isMentionRange(range: MentionRangeLike): boolean {
  return typeof range.mentionAci === 'string';
}

export function tokenizeMentions(
  text: string,
  ranges: ReadonlyArray<MentionRangeLike> | null | undefined
): TokenizeResult {
  const allRanges = ranges ?? [];
  const mentions = allRanges
    .filter(isMentionRange)
    .slice()
    .sort((a, b) => a.start - b.start)
    .map(range => ({
      mentionAci: range.mentionAci as string,
      replacementText: range.replacementText ?? '',
    }));
  const hasFormatting = allRanges.some(range => !isMentionRange(range));

  let placeholderCount = 0;
  for (const ch of text) {
    if (ch === MENTION_PLACEHOLDER) {
      placeholderCount += 1;
    }
  }

  if (placeholderCount !== mentions.length) {
    // Draft text and ranges disagree; filling could drop or invent a
    // mention, so refuse before any translation is requested.
    return { ok: false, tokenized: text, mentions, hasFormatting };
  }

  let index = 0;
  let tokenized = '';
  for (const ch of text) {
    if (ch === MENTION_PLACEHOLDER) {
      tokenized += mentionToken(index);
      index += 1;
    } else {
      tokenized += ch;
    }
  }

  return { ok: true, tokenized, mentions, hasFormatting };
}

// Display-only substitution: tokens render as @<replacementText> so the
// preview bar stays readable while streaming. Never used for filling.
export function displaySubstitute(
  translated: string,
  mentions: ReadonlyArray<MentionInfo>
): string {
  return translated.replace(
    MENTION_TOKEN_PATTERN,
    (_match, digits: string) => {
      const mention = mentions[Number(digits)];
      return mention ? `@${mention.replacementText}` : '';
    }
  );
}

export function verifyMentionTokens(
  translated: string,
  mentions: ReadonlyArray<MentionInfo>
): boolean {
  const seen: Array<number> = [];
  for (const match of translated.matchAll(MENTION_TOKEN_PATTERN)) {
    seen.push(Number(match[1]));
  }
  if (seen.length !== mentions.length) {
    return false;
  }
  for (let i = 0; i < seen.length; i += 1) {
    if (seen[i] !== i) {
      return false;
    }
  }
  // Stray private-use delimiters outside a well-formed token mean the
  // engine mangled a token; refuse rather than guess.
  let openCount = 0;
  let closeCount = 0;
  for (const ch of translated) {
    if (ch === '\uE000') {
      openCount += 1;
    } else if (ch === '\uE001') {
      closeCount += 1;
    }
  }
  return openCount === mentions.length && closeCount === mentions.length;
}

export function reassembleMentions(
  translated: string,
  mentions: ReadonlyArray<MentionInfo>
): ReassembleResult {
  if (!verifyMentionTokens(translated, mentions)) {
    return { ok: false };
  }

  const ranges: Array<DraftBodyRangeMention> = [];
  let text = '';
  let lastIndex = 0;
  for (const match of translated.matchAll(MENTION_TOKEN_PATTERN)) {
    const matchIndex = match.index ?? 0;
    text += translated.slice(lastIndex, matchIndex);
    const mention = mentions[Number(match[1])];
    if (!mention) {
      return { ok: false };
    }
    ranges.push({
      start: text.length,
      length: 1,
      mentionAci: mention.mentionAci as DraftBodyRangeMention['mentionAci'],
      replacementText: mention.replacementText,
    });
    text += MENTION_PLACEHOLDER;
    lastIndex = matchIndex + match[0].length;
  }
  text += translated.slice(lastIndex);

  return { ok: true, text, ranges };
}
