// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Composer translation preview bar (design §4.2).
//
// Hard rules enforced here:
// - Preview completion NEVER sends. Fill (Tab / 使用译文） only replaces
//   composer text via onFill -> InputApi.setContents; sending stays
//   upstream's handleSubmit on user-filled text.
// - No translate-on-send anywhere: this component has no send path.
// - Mention-unsafe translations refuse to fill, with a visible hint.
// - Errors stay visible with a retry affordance; never silent-hide.

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
} from 'react';

import type { DraftBodyRangeMention } from '../types/BodyRange.std.ts';
import {
  parseTranslateDelta,
  type EffectiveSignalSetting,
} from './artistBridge.preload.ts';
import { ArtistStrings } from './artistStrings.std.ts';
import {
  displaySubstitute,
  reassembleMentions,
  tokenizeMentions,
  verifyMentionTokens,
  type MentionRangeLike,
  type TokenizeResult,
} from './mentionFill.std.ts';
import {
  canFillPreview,
  initialPreviewState,
  previewReducer,
} from './previewState.std.ts';
import { stripPunctuationPreservingTokens } from './punctuation.std.ts';

export type ArtistPreviewBarHandle = {
  tryFill: () => boolean;
};

export type TranslationPreviewBarProps = {
  conversationKey: string;
  setting: EffectiveSignalSetting;
  draftText: string;
  draftBodyRanges: ReadonlyArray<MentionRangeLike> | null;
  guardWarning: boolean;
  onFill: (text: string, ranges: Array<DraftBodyRangeMention>) => void;
};

const DEBOUNCE_MS = 400;

function streamIdMatches(deltaStreamId: string, mine: string | null): boolean {
  if (!mine) {
    return false;
  }
  // Artist may namespace stream ids per instance; accept our id with
  // any prefix as long as it is the suffix.
  return deltaStreamId === mine || deltaStreamId.endsWith(mine);
}

const barStyle: CSSProperties = {
  padding: '6px 12px',
  borderTop: '1px solid rgba(128, 128, 128, 0.25)',
};

const textStyle: CSSProperties = {
  color: 'var(--artist-translation-color, currentColor)',
  fontSize: 'var(--artist-translation-font-size, inherit)',
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
};

const metaStyle: CSSProperties = {
  fontSize: 12,
  opacity: 0.7,
};

const buttonStyle: CSSProperties = {
  background: 'none',
  border: '1px solid currentColor',
  borderRadius: 6,
  color: 'inherit',
  cursor: 'pointer',
  fontSize: 12,
  marginLeft: 8,
  padding: '2px 8px',
};

const warningStyle: CSSProperties = {
  background: 'rgba(179, 38, 30, 0.12)',
  borderRadius: 6,
  fontSize: 13,
  fontWeight: 600,
  padding: '4px 8px',
};

export const TranslationPreviewBar = forwardRef<
  ArtistPreviewBarHandle,
  TranslationPreviewBarProps
>(function TranslationPreviewBar(props, ref): JSX.Element | null {
  const {
    conversationKey,
    setting,
    draftText,
    draftBodyRanges,
    guardWarning,
    onFill,
  } = props;

  const [state, dispatch] = useReducer(previewReducer, initialPreviewState);
  const [tokenizeBlocked, setTokenizeBlocked] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;
  const draftRef = useRef(draftText);
  draftRef.current = draftText;
  const rangesRef = useRef(draftBodyRanges);
  rangesRef.current = draftBodyRanges;
  const settingRef = useRef(setting);
  settingRef.current = setting;
  const streamCounterRef = useRef(0);
  const currentStreamIdRef = useRef<string | null>(null);
  const tokenizeRef = useRef<TokenizeResult | null>(null);
  const lastFilledTextRef = useRef<string | null>(null);
  const onFillRef = useRef(onFill);
  onFillRef.current = onFill;

  const abortCurrentStream = useCallback(() => {
    const streamId = currentStreamIdRef.current;
    currentStreamIdRef.current = null;
    if (streamId) {
      void window.ArtistSignal?.bridge
        .translateStreamAbort(streamId)
        .catch(() => undefined);
    }
  }, []);

  const startPreview = useCallback(
    (draft: string) => {
      const bridge = window.ArtistSignal?.bridge;
      if (!bridge) {
        return;
      }
      const currentSetting = settingRef.current;
      const tokenized = tokenizeMentions(draft, rangesRef.current);
      tokenizeRef.current = tokenized;
      if (!tokenized.ok) {
        abortCurrentStream();
        setTokenizeBlocked(true);
        dispatch({ type: 'reset' });
        return;
      }
      setTokenizeBlocked(false);
      abortCurrentStream();
      streamCounterRef.current += 1;
      const streamId = `artist-preview-${Date.now()}-${streamCounterRef.current}-${Math.random().toString(36).slice(2, 8)}`;
      currentStreamIdRef.current = streamId;
      dispatch({ type: 'start', streamId, sourceText: draft });
      bridge
        .translateStreamStart({
          streamId,
          text: tokenized.tokenized,
          sourceLang: currentSetting.sendSource,
          targetLang: currentSetting.sendTarget,
          conversationKey,
          isGroup: currentSetting.isGroup,
        })
        .then(({ ok }) => {
          if (!ok) {
            dispatch({
              type: 'error',
              streamId,
              error: 'stream start rejected',
            });
          }
        })
        .catch(() => {
          dispatch({ type: 'error', streamId, error: 'stream start failed' });
        });
    },
    [abortCurrentStream, conversationKey]
  );

  // Delta listener: registered once, filtered by the live stream id.
  useEffect(() => {
    const bridge = window.ArtistSignal?.bridge;
    if (!bridge) {
      return;
    }
    bridge.onTranslateDelta(raw => {
      const delta = parseTranslateDelta(raw);
      if (!delta || !streamIdMatches(delta.streamId, currentStreamIdRef.current)) {
        return;
      }
      const streamId = currentStreamIdRef.current as string;
      if (delta.error) {
        dispatch({ type: 'error', streamId, error: delta.error });
        return;
      }
      if (delta.delta) {
        dispatch({
          type: 'delta',
          streamId,
          delta: delta.delta,
          engine: delta.engine,
        });
      }
      if (delta.done) {
        dispatch({ type: 'done', streamId, engine: delta.engine });
      }
    });
  }, []);

  // Debounced preview scheduling keyed on draft + effective pair.
  const { previewEnabled, sendSource, sendTarget } = setting;
  useEffect(() => {
    if (!previewEnabled) {
      abortCurrentStream();
      dispatch({ type: 'reset' });
      return;
    }
    if (!draftText.trim() || draftText === lastFilledTextRef.current) {
      abortCurrentStream();
      dispatch({ type: 'reset' });
      return;
    }
    const timer = window.setTimeout(() => {
      startPreview(draftText);
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [
    draftText,
    previewEnabled,
    sendSource,
    sendTarget,
    conversationKey,
    abortCurrentStream,
    startPreview,
  ]);

  useEffect(() => abortCurrentStream, [abortCurrentStream]);

  const tryFill = useCallback((): boolean => {
    const current = stateRef.current;
    if (!canFillPreview(current, draftRef.current)) {
      return false;
    }
    const tokenized = tokenizeRef.current;
    if (!tokenized) {
      return false;
    }
    const stripped = stripPunctuationPreservingTokens(
      current.translation,
      settingRef.current.punctuation
    );
    const reassembled = reassembleMentions(stripped, tokenized.mentions);
    if (!reassembled.ok) {
      setTokenizeBlocked(true);
      return false;
    }
    // Fill replaces draft text only. It never sends: the user still
    // presses Enter / send on the filled text (upstream handleSubmit).
    lastFilledTextRef.current = reassembled.text;
    onFillRef.current(reassembled.text, reassembled.ranges);
    abortCurrentStream();
    dispatch({ type: 'reset' });
    return true;
  }, [abortCurrentStream]);

  useImperativeHandle(ref, () => ({ tryFill }), [tryFill]);

  const tokenized = tokenizeRef.current;
  const fillBlockedByMentions =
    tokenizeBlocked ||
    (state.phase === 'done' &&
      tokenized != null &&
      !verifyMentionTokens(state.translation, tokenized.mentions));
  const showFormattingHint =
    state.phase === 'done' &&
    tokenized?.hasFormatting === true &&
    !fillBlockedByMentions;
  const displayText =
    tokenized && state.translation
      ? displaySubstitute(state.translation, tokenized.mentions)
      : state.translation;
  const textOpacity =
    setting.display.overlayTextColor === 'auto' ? 0.85 : 1;

  const showPreview =
    setting.previewEnabled &&
    (state.phase !== 'idle' || tokenizeBlocked);
  if (!showPreview && !guardWarning) {
    return null;
  }

  return (
    <div style={barStyle}>
      {guardWarning ? (
        <div role="alert" style={warningStyle}>
          {ArtistStrings.blockChineseWarning}
        </div>
      ) : null}
      {showPreview && state.phase === 'streaming' ? (
        <div>
          <span style={metaStyle}>
            {ArtistStrings.previewTranslating}
            {state.engine ? ` · ${state.engine}` : ''}
          </span>
          {displayText ? (
            <div style={{ ...textStyle, opacity: textOpacity }}>
              {displayText}
            </div>
          ) : null}
        </div>
      ) : null}
      {showPreview && state.phase === 'done' ? (
        <div>
          <div style={{ ...textStyle, opacity: textOpacity }}>
            {displayText}
          </div>
          <div style={{ marginTop: 4 }}>
            {state.engine ? (
              <span style={metaStyle}>{state.engine}</span>
            ) : null}
            <button
              type="button"
              style={{
                ...buttonStyle,
                cursor: fillBlockedByMentions ? 'not-allowed' : 'pointer',
                opacity: fillBlockedByMentions ? 0.5 : 1,
              }}
              disabled={fillBlockedByMentions}
              onClick={() => {
                tryFill();
              }}
            >
              {ArtistStrings.previewUseTranslation}
            </button>
          </div>
          {fillBlockedByMentions ? (
            <div style={metaStyle}>
              {ArtistStrings.previewMentionUnsafe}
            </div>
          ) : null}
          {showFormattingHint ? (
            <div style={metaStyle}>
              {ArtistStrings.previewFormattingDropped}
            </div>
          ) : null}
        </div>
      ) : null}
      {showPreview && state.phase === 'error' ? (
        <div>
          <span>{ArtistStrings.previewFailed}</span>
          <button
            type="button"
            style={buttonStyle}
            onClick={() => startPreview(draftRef.current)}
          >
            {ArtistStrings.previewRetry}
          </button>
        </div>
      ) : null}
      {showPreview && state.phase === 'idle' && tokenizeBlocked ? (
        <div style={metaStyle}>{ArtistStrings.previewMentionUnsafe}</div>
      ) : null}
    </div>
  );
});
