// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Composer preview state machine (design §4.2). Pure reducer so the
// streaming lifecycle is testable without React or IPC.
//
// Manual-send invariant: this machine has no send transition. Filling
// the composer is a separate, explicit user action (Tab / 使用译文)
// that only replaces draft text; sending remains upstream's
// handleSubmit on user-filled text. Nothing here can dispatch a send.

export type PreviewPhase = 'idle' | 'streaming' | 'done' | 'error';

export type PreviewState = {
  phase: PreviewPhase;
  streamId: string | null;
  sourceText: string;
  translation: string;
  engine?: string;
  error?: string;
};

export type PreviewEvent =
  | { type: 'start'; streamId: string; sourceText: string }
  | { type: 'delta'; streamId: string; delta: string; engine?: string }
  | { type: 'done'; streamId: string; engine?: string }
  | { type: 'error'; streamId: string; error: string }
  | { type: 'reset' };

export const initialPreviewState: PreviewState = {
  phase: 'idle',
  streamId: null,
  sourceText: '',
  translation: '',
};

export function previewReducer(
  state: PreviewState,
  event: PreviewEvent
): PreviewState {
  switch (event.type) {
    case 'start':
      return {
        phase: 'streaming',
        streamId: event.streamId,
        sourceText: event.sourceText,
        translation: '',
      };
    case 'delta': {
      if (state.phase !== 'streaming' || state.streamId !== event.streamId) {
        return state;
      }
      return {
        ...state,
        translation: state.translation + event.delta,
        engine: event.engine ?? state.engine,
      };
    }
    case 'done': {
      if (state.phase !== 'streaming' || state.streamId !== event.streamId) {
        return state;
      }
      return {
        ...state,
        phase: 'done',
        engine: event.engine ?? state.engine,
      };
    }
    case 'error': {
      if (state.streamId !== event.streamId) {
        return state;
      }
      // Errors are sticky: the bar keeps showing 翻译失败，请重试 with a
      // retry affordance until the draft changes or a retry succeeds.
      // An error never silently hides the preview.
      return { ...state, phase: 'error', error: event.error };
    }
    case 'reset':
      return initialPreviewState;
    default:
      return state;
  }
}

// Fill is allowed only for a completed stream whose source draft is
// still the current draft (the user has not typed past the preview).
export function canFillPreview(
  state: PreviewState,
  currentDraft: string
): boolean {
  return (
    state.phase === 'done' &&
    state.translation.trim().length > 0 &&
    state.sourceText === currentDraft
  );
}
