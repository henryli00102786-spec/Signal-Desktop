// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Incoming-message translation block + voice-note transcription block
// (design §4.4). Rendered under the original message text / audio
// bubble; the original always stays visible.
//
// Virtualization note: these blocks add height to a timeline row after
// async translation resolves. The block renders its loading/button
// state immediately (same container) so the row grows once, and the
// fork-local cache makes re-mounts synchronous. Upstream row
// measurement observes content size, so growth is handled; rapid
// scroll may still show a one-frame adjustment on first translation.
// See PATCHES.md T13 fragility notes.

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
} from 'react';

import { Emoji } from '../axo/emoji.std.ts';
import {
  BodyRange,
  type HydratedBodyRangesType,
} from '../types/BodyRange.std.ts';
import {
  parseVoiceResult,
  parseVoiceTranscriptEntry,
  type EffectiveSignalSetting,
} from './artistBridge.preload.ts';
import { ArtistStrings } from './artistStrings.std.ts';
import { artistTranslationStore } from './artistTranslationStore.dom.ts';
import { resolveArtistConversation } from './conversationKey.preload.ts';
import { stripPunctuation } from './punctuation.std.ts';

const blockStyle: CSSProperties = {
  borderLeft: '2px solid var(--artist-translation-color, currentColor)',
  marginTop: 4,
  paddingLeft: 8,
};

const translationTextStyle: CSSProperties = {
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
  padding: '2px 8px',
};

function useArtistSetting(
  conversationId: string
): EffectiveSignalSetting | null {
  const [setting, setSetting] = useState<EffectiveSignalSetting | null>(
    null
  );

  useEffect(() => {
    const api = window.ArtistSignal;
    if (!api) {
      return;
    }
    const ref = resolveArtistConversation(conversationId);
    let cancelled = false;
    const cached = api.settings.peek(ref.conversationKey);
    if (cached) {
      setSetting(cached);
    } else {
      api.settings
        .get({
          conversationId,
          conversationKey: ref.conversationKey,
          label: ref.label,
          isGroup: ref.isGroup,
        })
        .then(next => {
          if (!cancelled) {
            setSetting(next);
          }
        })
        .catch(() => undefined);
    }
    const unsubscribe = api.settings.subscribe(next => {
      if (next.conversationKey === ref.conversationKey) {
        setSetting(next);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [conversationId]);

  return setting;
}

function spoilerDeferred(
  bodyRanges: HydratedBodyRangesType | undefined,
  isSpoilerExpanded: Record<number, boolean> | undefined
): boolean {
  if (!bodyRanges) {
    return false;
  }
  const spoilerRanges = bodyRanges.filter(
    range =>
      BodyRange.isFormatting(range) &&
      range.style === BodyRange.Style.SPOILER
  );
  if (spoilerRanges.length === 0) {
    return false;
  }
  const expanded = isSpoilerExpanded ?? {};
  const anyExpanded = Object.values(expanded).some(Boolean);
  return !spoilerRanges.every(range => {
    const spoilerId = BodyRange.isFormatting(range)
      ? range.spoilerId
      : undefined;
    return spoilerId == null ? anyExpanded : expanded[spoilerId] === true;
  });
}

export type ArtistTranslationBlockProps = {
  messageId: string;
  conversationId: string;
  text: string;
  bodyRanges?: HydratedBodyRangesType;
  isSpoilerExpanded?: Record<number, boolean>;
  // Long-text messages carry the full body in a text attachment; until
  // it is downloaded the visible text is incomplete.
  longTextPending: boolean;
};

type BlockPhase = 'idle' | 'loading' | 'done' | 'error';

export function ArtistTranslationBlock(
  props: ArtistTranslationBlockProps
): JSX.Element | null {
  const {
    messageId,
    conversationId,
    text,
    bodyRanges,
    isSpoilerExpanded,
    longTextPending,
  } = props;
  const setting = useArtistSetting(conversationId);
  const [phase, setPhase] = useState<BlockPhase>('idle');
  const [translated, setTranslated] = useState<string | null>(null);
  const [engine, setEngine] = useState<string | undefined>(undefined);
  const requestedKeyRef = useRef<string | null>(null);

  const trimmed = text.trim();
  const emojiOnly =
    trimmed.length > 0 && Emoji.getJumboEmojiCount(trimmed) != null;
  const deferred = spoilerDeferred(bodyRanges, isSpoilerExpanded);

  const requestTranslation = useCallback(() => {
    if (!setting) {
      return;
    }
    const request = {
      messageId,
      text,
      sourceLang: setting.receiveSource,
      targetLang: setting.receiveTarget,
      conversationKey: setting.conversationKey,
      isGroup: setting.isGroup,
    };
    const key = `${messageId}:${setting.receiveTarget}:${text.length}:${text.slice(0, 32)}`;
    requestedKeyRef.current = key;
    const cached = artistTranslationStore.peek(request);
    if (cached) {
      setTranslated(cached.translated);
      setEngine(cached.engine);
      setPhase('done');
      return;
    }
    setPhase('loading');
    artistTranslationStore
      .request(request)
      .then(outcome => {
        if (requestedKeyRef.current !== key) {
          return;
        }
        setTranslated(outcome.translated);
        setEngine(outcome.engine);
        setPhase('done');
      })
      .catch(() => {
        if (requestedKeyRef.current !== key) {
          return;
        }
        setPhase('error');
      });
  }, [messageId, setting, text]);

  const autoTranslate =
    setting != null &&
    setting.receiveEnabled &&
    setting.realtimeTranslate &&
    (!setting.isGroup || setting.groupAutoTranslate);

  useEffect(() => {
    if (!autoTranslate || deferred || longTextPending || emojiOnly) {
      return;
    }
    if (!trimmed) {
      return;
    }
    requestTranslation();
  }, [
    autoTranslate,
    deferred,
    longTextPending,
    emojiOnly,
    trimmed,
    requestTranslation,
  ]);

  if (!window.ArtistSignal || !setting || !setting.receiveEnabled) {
    return null;
  }
  if (!trimmed || emojiOnly) {
    return null;
  }

  const textOpacity =
    setting.display.overlayTextColor === 'auto' ? 0.85 : 1;

  if (longTextPending) {
    return (
      <div style={blockStyle}>
        <button type="button" style={{ ...buttonStyle, opacity: 0.5 }} disabled>
          {ArtistStrings.translateButton}
        </button>
        <span style={{ ...metaStyle, marginLeft: 8 }}>
          {ArtistStrings.longTextPending}
        </span>
      </div>
    );
  }

  if (deferred) {
    return (
      <div style={blockStyle}>
        <span style={metaStyle}>{ArtistStrings.spoilerDeferred}</span>
      </div>
    );
  }

  if (phase === 'done' && translated != null) {
    return (
      <div style={blockStyle}>
        <div
          style={{ ...translationTextStyle, opacity: textOpacity }}
          title={engine}
        >
          {stripPunctuation(translated, setting.punctuation)}
        </div>
      </div>
    );
  }

  if (phase === 'loading') {
    return (
      <div style={blockStyle}>
        <span style={metaStyle}>{ArtistStrings.translating}</span>
      </div>
    );
  }

  if (phase === 'error') {
    return (
      <div style={blockStyle}>
        <button type="button" style={buttonStyle} onClick={requestTranslation}>
          {ArtistStrings.translateFailedRetry}
        </button>
      </div>
    );
  }

  return (
    <div style={blockStyle}>
      <button type="button" style={buttonStyle} onClick={requestTranslation}>
        {ArtistStrings.translateButton}
      </button>
    </div>
  );
}

export type ArtistVoiceBlockProps = {
  messageId: string;
  conversationId: string;
};

type VoicePhase = 'checking' | 'idle' | 'loading' | 'done' | 'error';

export function ArtistVoiceBlock(
  props: ArtistVoiceBlockProps
): JSX.Element | null {
  const { messageId, conversationId } = props;
  const setting = useArtistSetting(conversationId);
  const [phase, setPhase] = useState<VoicePhase>('checking');
  const [transcript, setTranscript] = useState<string | null>(null);
  const [translated, setTranslated] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  // Persisted transcripts render on mount without re-transcribing.
  useEffect(() => {
    const api = window.ArtistSignal;
    if (!api || !setting) {
      return;
    }
    let cancelled = false;
    api.bridge
      .voiceTranscriptGet({
        conversationKey: setting.conversationKey,
        messageId,
        isGroup: setting.isGroup,
      })
      .then(raw => {
        if (cancelled) {
          return;
        }
        const entry = parseVoiceTranscriptEntry(raw);
        if (entry) {
          setTranscript(entry.transcript);
          setTranslated(entry.translated);
          setPhase('done');
        } else {
          setPhase('idle');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPhase('idle');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [messageId, setting]);

  const transcribe = useCallback(() => {
    const api = window.ArtistSignal;
    if (!api || !setting || inFlightRef.current) {
      return;
    }
    inFlightRef.current = true;
    setPhase('loading');
    api.bridge
      .voiceTranscribeByMessage({
        conversationKey: setting.conversationKey,
        messageId,
        sourceLang: setting.receiveSource,
        targetLang: setting.receiveTarget,
        isGroup: setting.isGroup,
      })
      .then(raw => {
        const result = parseVoiceResult(raw);
        if (result.ok && result.transcript) {
          setTranscript(result.transcript);
          setTranslated(result.translated ?? null);
          setPhase('done');
        } else {
          setPhase('error');
        }
      })
      .catch(() => {
        setPhase('error');
      })
      .finally(() => {
        inFlightRef.current = false;
      });
  }, [messageId, setting]);

  if (!window.ArtistSignal || !setting || !setting.receiveEnabled) {
    return null;
  }

  const textOpacity =
    setting.display.overlayTextColor === 'auto' ? 0.85 : 1;

  if (phase === 'done' && transcript != null) {
    return (
      <div style={blockStyle}>
        <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {transcript}
        </div>
        {translated ? (
          <div
            style={{
              ...translationTextStyle,
              marginTop: 2,
              opacity: textOpacity,
            }}
          >
            {stripPunctuation(translated, setting.punctuation)}
          </div>
        ) : null}
      </div>
    );
  }

  if (phase === 'loading') {
    return (
      <div style={blockStyle}>
        <span style={metaStyle}>{ArtistStrings.voiceTranscribing}</span>
      </div>
    );
  }

  if (phase === 'checking') {
    return (
      <div style={blockStyle}>
        <button type="button" style={{ ...buttonStyle, opacity: 0.5 }} disabled>
          {ArtistStrings.voiceTranscribeButton}
        </button>
      </div>
    );
  }

  if (phase === 'error') {
    return (
      <div style={blockStyle}>
        <button type="button" style={buttonStyle} onClick={transcribe}>
          {ArtistStrings.voiceFailedRetry}
        </button>
      </div>
    );
  }

  return (
    <div style={blockStyle}>
      <button type="button" style={buttonStyle} onClick={transcribe}>
        {ArtistStrings.voiceTranscribeButton}
      </button>
    </div>
  );
}
