// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// Artist fork UI strings (zh-CN, hardcoded for D2; i18n debt noted in
// PATCHES.md). Kept in one place so a later localization pass has a
// single file to convert.

export const ArtistStrings = {
  previewPlaceholder: '输入消息（译文预览在上方，Tab 填入）',
  previewLabel: '译文预览：',
  previewTranslating: '翻译中…',
  scrollToBottom: '回到底部',
  previewUseTranslation: '使用译文',
  previewFailed: '翻译失败，请重试',
  previewRetry: '重试',
  previewMentionUnsafe: '含提及时译文无法安全填入，请手动处理提及后重试',
  previewFormattingDropped: '填入后将清除文字格式',
  blockChineseWarning: '已开启禁发中文：消息中仍有中文，请先填入译文或关闭该开关',
  translateButton: '翻译',
  translating: '翻译中…',
  translateFailedRetry: '翻译失败，点击重试',
  spoilerDeferred: '含剧透内容，展开原文后显示译文',
  longTextPending: '下载完整消息后可翻译',
  voiceTranscribeButton: '转文字',
  voiceTranscribing: '转录中…',
  voiceFailedRetry: '转录失败，点击重试',
} as const;
