// Copyright 2026 Artist contributors
// SPDX-License-Identifier: AGPL-3.0-only
//
// 禁发中文 send guard predicate (design §4.3). Pure and shared by the
// composer submit hook, the settings cache, and tests.

export type SendGuardSetting = {
  blockChineseSend: boolean;
  sendTarget: string;
};

const CHINESE_SEND_TARGETS = new Set(['zh-Hans', 'zh-Hant', 'yue']);

// CJK unified ideographs (incl. extension A and compatibility). The
// whole draft is tested: U+FFFC mention placeholders and URLs do not
// exempt a message, matching the Artist-side rule.
const CJK_PATTERN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;

export function shouldBlockChineseSend(
  setting: SendGuardSetting,
  text: string
): boolean {
  if (!setting.blockChineseSend) {
    return false;
  }
  if (CHINESE_SEND_TARGETS.has(setting.sendTarget)) {
    return false;
  }
  return CJK_PATTERN.test(text);
}
