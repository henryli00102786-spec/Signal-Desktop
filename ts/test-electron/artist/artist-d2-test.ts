// D2 fork-side tests: mention-safe fill, send guard, preview state
// machine, punctuation strip. Same assertion style as the D1 test;
// pure modules only, so the suite runs under test-electron and under
// plain Node type-stripping for a quick local check.

import {
  displaySubstitute,
  reassembleMentions,
  tokenizeMentions,
  verifyMentionTokens,
} from '../../artist/mentionFill.std';
import { shouldBlockChineseSend } from '../../artist/sendGuard.std';
import {
  canFillPreview,
  initialPreviewState,
  previewReducer,
} from '../../artist/previewState.std';
import {
  stripPunctuation,
  stripPunctuationPreservingTokens,
} from '../../artist/punctuation.std';

const FFFC = '\uFFFC';

export function runArtistD2Assertions(
  assert: (cond: boolean, message: string) => void
): void {
  // ---- mentionFill: no-mention passthrough ----
  const plain = tokenizeMentions('hello world', []);
  assert(plain.ok, 'no-mention tokenize ok');
  assert(plain.tokenized === 'hello world', 'no-mention tokenize passthrough');
  assert(plain.hasFormatting === false, 'no-mention has no formatting');
  const plainFill = reassembleMentions('bonjour', []);
  assert(
    plainFill.ok && plainFill.text === 'bonjour' && plainFill.ranges.length === 0,
    'no-mention reassemble passthrough'
  );

  // ---- mentionFill: single mention preserved with correct range ----
  const single = tokenizeMentions(`hi ${FFFC} !`, [
    { start: 3, length: 1, mentionAci: 'aci-1', replacementText: 'Alice' },
  ]);
  assert(single.ok, 'single mention tokenize ok');
  assert(
    single.tokenized === 'hi \uE0000\uE001 !',
    'single mention tokenized with private-use token'
  );
  assert(
    displaySubstitute(single.tokenized, single.mentions) === 'hi @Alice !',
    'display substitution renders @replacementText'
  );
  const singleFill = reassembleMentions(
    'salut \uE0000\uE001 !',
    single.mentions
  );
  assert(singleFill.ok, 'single mention reassemble ok');
  if (singleFill.ok) {
    assert(
      singleFill.text === `salut ${FFFC} !`,
      'single mention reassembled to U+FFFC'
    );
    assert(
      singleFill.ranges.length === 1 &&
        singleFill.ranges[0]?.start === 6 &&
        singleFill.ranges[0]?.length === 1 &&
        singleFill.ranges[0]?.mentionAci === 'aci-1' &&
        singleFill.ranges[0]?.replacementText === 'Alice',
      'single mention range recomputed at new offset'
    );
  }

  // ---- mentionFill: multiple mentions keep order and identity ----
  const multi = tokenizeMentions(`${FFFC} and ${FFFC}`, [
    { start: 0, length: 1, mentionAci: 'aci-a', replacementText: 'A' },
    { start: 6, length: 1, mentionAci: 'aci-b', replacementText: 'B' },
  ]);
  assert(multi.ok, 'multi mention tokenize ok');
  const multiFill = reassembleMentions(
    '\uE0000\uE001 et \uE0001\uE001',
    multi.mentions
  );
  assert(multiFill.ok, 'multi mention reassemble ok');
  if (multiFill.ok) {
    assert(
      multiFill.ranges[0]?.mentionAci === 'aci-a' &&
        multiFill.ranges[1]?.mentionAci === 'aci-b' &&
        multiFill.ranges[1]?.start === 5,
      'multi mention ranges preserve identity and order'
    );
  }

  // ---- mentionFill: mangled tokens refuse the fill ----
  assert(
    verifyMentionTokens('salut !', single.mentions) === false,
    'missing token fails verification'
  );
  assert(
    reassembleMentions('salut !', single.mentions).ok === false,
    'missing token refuses fill'
  );
  assert(
    reassembleMentions(
      '\uE0001\uE001 et \uE0000\uE001',
      multi.mentions
    ).ok === false,
    'reordered tokens refuse fill'
  );
  assert(
    reassembleMentions(
      '\uE0000\uE001 \uE0000\uE001',
      single.mentions
    ).ok === false,
    'duplicated token refuses fill'
  );
  assert(
    reassembleMentions('\uE0000', single.mentions).ok === false,
    'truncated token refuses fill'
  );

  // ---- mentionFill: draft/range mismatch refuses before translate ----
  const mismatch = tokenizeMentions(`hi ${FFFC}`, []);
  assert(mismatch.ok === false, 'placeholder without range refuses tokenize');

  // ---- mentionFill: formatting present is flagged (dropped on fill) ----
  const formatted = tokenizeMentions('bold text', [
    { start: 0, length: 4, style: 1 },
  ]);
  assert(formatted.ok && formatted.hasFormatting, 'formatting flagged');
  const formattedFill = reassembleMentions('texte gras', formatted.mentions);
  assert(
    formattedFill.ok && formattedFill.ranges.length === 0,
    'fill drops formatting ranges'
  );

  // ---- sendGuard predicate ----
  assert(
    shouldBlockChineseSend(
      { blockChineseSend: true, sendTarget: 'en' },
      '你好 hello'
    ) === true,
    'guard blocks CJK with English target'
  );
  assert(
    shouldBlockChineseSend(
      { blockChineseSend: true, sendTarget: 'en' },
      'hello only'
    ) === false,
    'guard passes filled non-CJK text'
  );
  assert(
    shouldBlockChineseSend(
      { blockChineseSend: false, sendTarget: 'en' },
      '你好'
    ) === false,
    'guard off passes CJK'
  );
  for (const target of ['zh-Hans', 'zh-Hant', 'yue']) {
    assert(
      shouldBlockChineseSend(
        { blockChineseSend: true, sendTarget: target },
        '你好'
      ) === false,
      `guard exempt for Chinese target ${target}`
    );
  }
  assert(
    shouldBlockChineseSend(
      { blockChineseSend: true, sendTarget: 'ja' },
      '漢字'
    ) === true,
    'guard blocks extension/compatibility CJK range'
  );

  // ---- preview state machine ----
  let state = previewReducer(initialPreviewState, {
    type: 'start',
    streamId: 's1',
    sourceText: '你好',
  });
  assert(state.phase === 'streaming', 'preview start -> streaming');
  state = previewReducer(state, {
    type: 'delta',
    streamId: 'other',
    delta: 'ignored',
  });
  assert(state.translation === '', 'delta for other stream ignored');
  state = previewReducer(state, {
    type: 'delta',
    streamId: 's1',
    delta: 'hel',
    engine: 'local',
  });
  state = previewReducer(state, { type: 'delta', streamId: 's1', delta: 'lo' });
  assert(state.translation === 'hello', 'deltas accumulate');
  assert(state.engine === 'local', 'engine label retained');
  assert(
    canFillPreview(state, '你好') === false,
    'no fill while streaming'
  );
  state = previewReducer(state, { type: 'done', streamId: 's1' });
  assert(state.phase === 'done', 'done -> done phase');
  assert(canFillPreview(state, '你好') === true, 'fill allowed when done');
  assert(
    canFillPreview(state, '你好呀') === false,
    'fill refused after draft moved past preview'
  );

  // Error is sticky and visible; retry starts a fresh stream.
  let errored = previewReducer(state, {
    type: 'start',
    streamId: 's2',
    sourceText: '你好',
  });
  errored = previewReducer(errored, {
    type: 'error',
    streamId: 's2',
    error: 'boom',
  });
  assert(errored.phase === 'error', 'error -> error phase');
  assert(
    canFillPreview(errored, '你好') === false,
    'no fill from error state'
  );
  const retried = previewReducer(errored, {
    type: 'start',
    streamId: 's3',
    sourceText: '你好',
  });
  assert(
    retried.phase === 'streaming' && retried.translation === '',
    'retry restarts cleanly'
  );

  // Abort/reset returns to idle; late deltas cannot resurrect it.
  const reset = previewReducer(retried, { type: 'reset' });
  assert(reset.phase === 'idle', 'reset -> idle');
  const late = previewReducer(reset, {
    type: 'delta',
    streamId: 's3',
    delta: 'late',
  });
  assert(late.phase === 'idle', 'late delta after abort ignored');

  // Never-send invariant: the machine exposes no send transition and
  // fill eligibility is the only completion outcome. Filling replaces
  // draft text; sending remains upstream handleSubmit.
  const phases = new Set<string>();
  let probe = initialPreviewState;
  for (const event of [
    { type: 'start', streamId: 'x', sourceText: 'a' },
    { type: 'delta', streamId: 'x', delta: 'b' },
    { type: 'done', streamId: 'x' },
    { type: 'error', streamId: 'x', error: 'e' },
    { type: 'reset' },
  ] as const) {
    probe = previewReducer(probe, event);
    phases.add(probe.phase);
  }
  assert(
    [...phases].every(phase =>
      ['idle', 'streaming', 'done', 'error'].includes(phase)
    ),
    'preview machine has no send phase'
  );

  // ---- punctuation strip ----
  assert(
    stripPunctuation('你好，世界。', { strip: true, list: '，。' }) === '你好世界',
    'punctuation strip removes listed chars'
  );
  assert(
    stripPunctuation('你好，世界。', { strip: false, list: '，。' }) ===
      '你好，世界。',
    'punctuation strip off passes through'
  );
  assert(
    stripPunctuation('a,  b!', { strip: true, list: [',', '!'] }) === 'a b',
    'punctuation strip accepts array list and collapses spaces'
  );
  const strippedTokens = stripPunctuationPreservingTokens(
    'hi, \uE0000\uE001!',
    { strip: true, list: ',!' }
  );
  assert(
    strippedTokens === 'hi \uE0000\uE001',
    'token-preserving strip leaves mention tokens intact'
  );
  assert(
    verifyMentionTokens(strippedTokens, single.mentions) === true,
    'stripped tokenized text still verifies'
  );
}
